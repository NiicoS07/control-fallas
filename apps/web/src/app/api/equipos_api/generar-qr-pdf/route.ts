import { createHash } from 'crypto';
import { NextRequest } from 'next/server';
import { PrincipalKind } from '@prisma/client';
import QRCode from 'qrcode';
import { jsPDF } from 'jspdf';
import { withIdempotency } from '@/lib/api/idempotency';
import { runQrRenderTestHook } from '@/lib/api/qr-render-coordination';
import { ApiError, jsonError, StoredHttpOutcome, toApiError } from '@/lib/api/rest';
import {
  AggregateType, DomainEventType, type DomainEventDraft, actorFromPrincipal, emitDomainEvents,
  equipmentQrQueryKeys, equipmentScopes,
} from '@/lib/api/realtime-events';
import { authorize, requireTenant } from '@/lib/auth/authorize';
import { authenticateRequest } from '@/lib/auth/session';
import { prisma } from '@/lib/prisma';

/** The exact fields the PDF render consumes. Anything outside this set cannot invalidate rendered bytes. */
function renderFieldsHash(item: {
  id: number; codigoQR: string | null;
  tipo: { nombre: string }; marca: { nombre: string } | null; modelo: { nombre: string } | null;
}): string {
  const canonical = JSON.stringify([item.id, item.codigoQR, item.tipo.nombre, item.marca?.nombre ?? null, item.modelo?.nombre ?? null]);
  return createHash('sha256').update(canonical, 'utf8').digest('hex');
}

type RenderSnapshot = { id: number; version: number; hash: string };

function parseEquipmentIds(body: { equipoIds?: unknown }): number[] {
  if (!Array.isArray(body.equipoIds) || body.equipoIds.length < 1 || body.equipoIds.length > 50) {
    throw new ApiError(400, 'BAD_REQUEST', 'equipoIds debe contener entre 1 y 50 IDs');
  }
  const equipmentIds = body.equipoIds.map(Number);
  if (equipmentIds.some((id) => !Number.isInteger(id)) || new Set(equipmentIds).size !== equipmentIds.length) {
    throw new ApiError(400, 'BAD_REQUEST', 'equipoIds debe contener IDs enteros unicos');
  }
  return equipmentIds;
}

async function renderPdf(items: {
  codigoQR: string | null; tipo: { nombre: string }; marca: { nombre: string } | null; modelo: { nombre: string } | null;
}[]): Promise<Uint8Array> {
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageHeight = pdf.internal.pageSize.getHeight();
  const margin = 15;
  const qrSize = 60;
  let currentX = margin;
  let currentY = margin;
  let count = 0;
  for (const item of items) {
    const qr = await QRCode.toDataURL(item.codigoQR!, { width: 500, margin: 1 });
    if (currentY + qrSize + 30 > pageHeight - margin) {
      pdf.addPage();
      currentX = margin;
      currentY = margin;
      count = 0;
    }
    pdf.addImage(qr, 'PNG', currentX, currentY, qrSize, qrSize);
    pdf.setFontSize(10);
    pdf.setFont('helvetica', 'bold');
    pdf.text(item.codigoQR!, currentX + qrSize / 2, currentY + qrSize + 5, { align: 'center' });
    pdf.setFontSize(8);
    pdf.setFont('helvetica', 'normal');
    pdf.text(`Tipo: ${item.tipo.nombre}`, currentX + qrSize / 2, currentY + qrSize + 10, {
      align: 'center',
    });
    if (item.marca) {
      pdf.text(
        `${item.marca.nombre}${item.modelo ? ` - ${item.modelo.nombre}` : ''}`,
        currentX + qrSize / 2,
        currentY + qrSize + 15,
        { align: 'center' },
      );
    }
    count += 1;
    if (count % 2 === 0) {
      currentX = margin;
      currentY += qrSize + 30;
    } else {
      currentX += qrSize + 10;
    }
  }
  return new Uint8Array(pdf.output('arraybuffer'));
}

export async function POST(request: NextRequest) {
  try {
    const principal = await authenticateRequest(request);
    const tenantId = requireTenant(principal);
    authorize(principal, 'ADMIN', { tenantId });
    const body = (await request.json().catch(() => ({}))) as { equipoIds?: unknown };

    // The QR contract renders first, then validates the render inputs under CAS:
    // read `(equipmentId, version, renderFieldsHash)`, render bytes outside the
    // transaction, and only then let the Serializable transaction confirm that
    // every version and hash is unchanged before it bumps and emits. A mismatch
    // is `409 QR_RENDER_STALE` with nothing mutated. Parsing is attempted twice
    // on purpose: softly here to decide whether rendering is even worthwhile,
    // and authoritatively inside the ledger so its 400 is stored and replayed.
    let equipmentIds: number[] | null = null;
    try { equipmentIds = parseEquipmentIds(body); } catch { equipmentIds = null; }

    let prerendered: { snapshot: RenderSnapshot[]; bytes: Uint8Array } | null = null;
    if (equipmentIds) {
      const preread = await prisma.equipo.findMany({
        where: { tenantId, id: { in: equipmentIds }, codigoQR: { not: null } },
        include: { tipo: true, marca: true, modelo: true },
        orderBy: { id: 'asc' },
      });
      if (preread.length === equipmentIds.length) {
        prerendered = {
          snapshot: preread.map((item) => ({ id: item.id, version: item.version, hash: renderFieldsHash(item) })),
          bytes: await renderPdf(preread),
        };
        await runQrRenderTestHook();
      }
    }

    return withIdempotency({
      request,
      routeId: 'equipment.qrPdf',
      principalKind: PrincipalKind.USER,
      principalId: principal.id,
      body: equipmentIds ? { equipoIds: equipmentIds } : body,
      execute: async (tx, context): Promise<StoredHttpOutcome> => {
        const ids = parseEquipmentIds(body);
        const equipment = await tx.equipo.findMany({
          where: { tenantId, id: { in: ids }, codigoQR: { not: null } },
          include: { tipo: true, marca: true, modelo: true, laboratorio: { select: { pisoId: true } }, aula: { select: { pisoId: true } } },
          orderBy: { id: 'asc' },
        });
        if (equipment.length !== ids.length) {
          throw new ApiError(404, 'NOT_FOUND', 'Equipo no encontrado');
        }
        if (!prerendered) {
          // Rows appeared between the pre-read and the transaction: the bytes we
          // would return were never rendered from this snapshot.
          throw new ApiError(409, 'QR_RENDER_STALE', 'El render del QR quedo obsoleto, reintente con una clave nueva');
        }
        const rendered = new Map(prerendered.snapshot.map((entry) => [entry.id, entry]));
        for (const item of equipment) {
          const entry = rendered.get(item.id);
          if (!entry || entry.version !== item.version || entry.hash !== renderFieldsHash(item)) {
            throw new ApiError(409, 'QR_RENDER_STALE', 'El render del QR quedo obsoleto, reintente con una clave nueva');
          }
        }

        const printedAt = new Date();
        const drafts: DomainEventDraft[] = [];
        for (const item of equipment) {
          const cas = await tx.equipo.updateMany({
            where: { tenantId, id: item.id, version: item.version },
            data: { qrImpreso: true, qrImpresoFecha: printedAt, version: { increment: 1 } },
          });
          if (cas.count !== 1) {
            throw new ApiError(409, 'QR_RENDER_STALE', 'El render del QR quedo obsoleto, reintente con una clave nueva');
          }
          // Printing a label moves nothing: the audience is the full stable
          // Equipment scope set, but the invalidation stays limited to EK/ED/EM
          // — no layout, no map.
          const scopeSet = equipmentScopes(item);
          drafts.push({
            aggregateType: AggregateType.EQUIPMENT, aggregateId: String(item.id), aggregateVersion: item.version + 1,
            type: DomainEventType.EquipmentChanged, changeKinds: ['qr_printed'],
            beforeScopes: scopeSet, afterScopes: scopeSet,
            queryKeys: equipmentQrQueryKeys(tenantId, item),
            payload: { equipoId: item.id, codigoQR: item.codigoQR },
          });
        }
        await emitDomainEvents(tx, tenantId, context, actorFromPrincipal(principal), drafts);

        return {
          status: 200,
          mediaType: 'application/pdf',
          headers: {
            'content-disposition': `attachment; filename="equipos-qr-${context.commandId}.pdf"`,
          },
          body: prerendered.bytes,
        };
      },
    });
  } catch (error) {
    return jsonError(toApiError(error));
  }
}
