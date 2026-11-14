import { createHash } from 'crypto';
import { Buffer } from 'buffer';
import { NextRequest } from 'next/server';
import { PrincipalKind } from '@prisma/client';
import {
  agruparYOrdenarEquipos,
  validarOpcionesQr,
  type EquipoQr,
  type LaboratorioQr,
  type OpcionesQr,
} from '@/lib/equipos/qr-hoja';
import { generarPdfQr } from '@/lib/equipos/qr-pdf';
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
  laboratorioId: number | null; aulaId: number | null;
  laboratorio?: { layoutJson: unknown } | null; aula?: { nombre: string } | null;
}): string {
  const canonical = JSON.stringify([
    item.id, item.codigoQR, item.tipo.nombre, item.marca?.nombre ?? null,
    item.modelo?.nombre ?? null, item.laboratorioId, item.aulaId,
    item.laboratorio?.layoutJson ?? null, item.aula?.nombre ?? null,
  ]);
  return createHash('sha256').update(canonical, 'utf8').digest('hex');
}

type RenderSnapshot = { id: number; version: number; hash: string };

function parseEquipmentIds(body: { equipoIds?: unknown }): number[] {
  if (!Array.isArray(body.equipoIds) || body.equipoIds.length < 1 || body.equipoIds.length > 500) {
    throw new ApiError(400, 'BAD_REQUEST', 'equipoIds debe contener entre 1 y 500 IDs');
  }
  const equipmentIds = body.equipoIds.map(Number);
  if (equipmentIds.some((id) => !Number.isInteger(id)) || new Set(equipmentIds).size !== equipmentIds.length) {
    throw new ApiError(400, 'BAD_REQUEST', 'equipoIds debe contener IDs enteros unicos');
  }
  return equipmentIds;
}

async function renderEquipmentPdf(
  items: EquipoQr[],
  labs: LaboratorioQr[],
  options: OpcionesQr,
  colorPrimario: string | null,
  logo?: string,
): Promise<Uint8Array> {
  const groups = agruparYOrdenarEquipos(items, labs, options);
  return generarPdfQr(groups, labs, options, colorPrimario, logo);
}

export async function POST(request: NextRequest) {
  try {
    const principal = await authenticateRequest(request);
    const tenantId = requireTenant(principal);
    authorize(principal, 'ADMIN', { tenantId });
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const options = validarOpcionesQr(body);
    if (!options) throw new ApiError(400, 'BAD_REQUEST', 'Opciones de impresión inválidas');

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
        include: {
          tipo: true,
          marca: true,
          modelo: true,
          laboratorio: {
            select: { id: true, nombre: true, pisoId: true, piso: { select: { nombre: true } }, layoutJson: true },
          },
          aula: { select: { id: true, nombre: true, pisoId: true } },
        },
        orderBy: { id: 'asc' },
      });
      if (preread.length === equipmentIds.length) {
        const branding = await prisma.tenantBranding.findUnique({
          where: { tenantId },
          include: { logoPngAsset: { select: { bytes: true, mimeType: true } } },
        });
        const logo = branding?.logoPngAsset?.mimeType === 'image/png'
          && options.logo
          ? `data:image/png;base64,${Buffer.from(branding.logoPngAsset.bytes).toString('base64')}`
          : undefined;
        const labs: LaboratorioQr[] = preread.flatMap((item) => item.laboratorio
          ? [{ ...item.laboratorio, piso: item.laboratorio.piso?.nombre, layoutJson: item.laboratorio.layoutJson }]
          : []).filter((lab, index, all) => all.findIndex((candidate) => candidate.id === lab.id) === index);
        prerendered = {
          snapshot: preread.map((item) => ({ id: item.id, version: item.version, hash: renderFieldsHash(item) })),
          bytes: await renderEquipmentPdf(preread, labs, options, branding?.primaryColor ?? null, logo),
        };
        await runQrRenderTestHook();
      }
    }

    return withIdempotency({
      request,
      routeId: 'equipment.qrPdf',
      principalKind: PrincipalKind.USER,
      principalId: principal.id,
      body: equipmentIds ? { equipoIds: equipmentIds, ...options } : body,
      execute: async (tx, context): Promise<StoredHttpOutcome> => {
        const ids = parseEquipmentIds(body as { equipoIds?: unknown });
        const equipment = await tx.equipo.findMany({
          where: { tenantId, id: { in: ids }, codigoQR: { not: null } },
          include: {
          tipo: true,
          marca: true,
          modelo: true,
          laboratorio: {
            select: { id: true, nombre: true, pisoId: true, piso: { select: { nombre: true } }, layoutJson: true },
          },
          aula: { select: { id: true, nombre: true, pisoId: true } },
        },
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
