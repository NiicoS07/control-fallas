import { NextRequest } from 'next/server';
import { PrincipalKind } from '@prisma/client';
import { withIdempotency } from '@/lib/api/idempotency';
import { ApiError, jsonError, successOutcome, toApiError } from '@/lib/api/rest';
import {
  AggregateType, DomainEventType, type DomainEventDraft, actorFromPrincipal, emitDomainEvents,
  equipmentQrQueryKeys, equipmentScopes,
} from '@/lib/api/realtime-events';
import { authorize, requireTenant } from '@/lib/auth/authorize';
import { authenticateRequest } from '@/lib/auth/session';
import { generarCodigoQR } from '@/lib/qr';

const MAX_EQUIPOS = 200;

/**
 * Asigna un codigo QR a equipos que todavia no tienen uno. El QR solo nacia en
 * el alta (`generarQR`), asi que un equipo creado sin el no podia imprimirse
 * nunca. Los que ya tienen codigo no se tocan (el codigo impreso y pegado en el
 * equipo no debe cambiar): se informan en `yaTenian`.
 */
export async function POST(req: NextRequest) {
  try {
    const principal = await authenticateRequest(req);
    const tenantId = requireTenant(principal);
    authorize(principal, 'ADMIN', { tenantId });
    const body = await req.json().catch(() => ({}));
    return withIdempotency({
      request: req, routeId: 'equipment.qrGenerate', principalKind: PrincipalKind.USER, principalId: principal.id, body,
      retryPolicy: { txTimeoutMs: 20_000, wallClockBudgetMs: 25_000, retryOnTxTimeout: false },
      execute: async (tx, context) => {
        const ids: unknown = body?.equipoIds;
        if (!Array.isArray(ids) || ids.length < 1 || ids.length > MAX_EQUIPOS) {
          throw new ApiError(400, 'BAD_REQUEST', `equipoIds debe contener entre 1 y ${MAX_EQUIPOS} IDs`);
        }
        const equipoIds = ids.map(Number);
        if (equipoIds.some((id) => !Number.isInteger(id)) || new Set(equipoIds).size !== equipoIds.length) {
          throw new ApiError(400, 'BAD_REQUEST', 'equipoIds debe contener IDs enteros unicos');
        }
        const equipment = await tx.equipo.findMany({
          where: { tenantId, id: { in: equipoIds } },
          include: { laboratorio: { select: { pisoId: true } }, aula: { select: { pisoId: true } } },
          orderBy: { id: 'asc' },
        });
        if (equipment.length !== equipoIds.length) throw new ApiError(404, 'NOT_FOUND', 'Equipo no encontrado');

        const yaTenian = equipment.filter((item) => item.codigoQR).map((item) => item.id);
        const drafts: DomainEventDraft[] = [];
        const generados: Array<{ id: number; codigoQR: string }> = [];
        for (const item of equipment.filter((candidate) => !candidate.codigoQR)) {
          const codigoQR = generarCodigoQR();
          const cas = await tx.equipo.updateMany({
            where: { tenantId, id: item.id, version: item.version, codigoQR: null },
            data: { codigoQR, qrImpreso: false, qrImpresoFecha: null, version: { increment: 1 } },
          });
          if (cas.count !== 1) throw new ApiError(409, 'CONFLICT', 'El equipo fue modificado por otra operacion, reintente');
          generados.push({ id: item.id, codigoQR });
          const scopeSet = equipmentScopes(item);
          drafts.push({
            aggregateType: AggregateType.EQUIPMENT, aggregateId: String(item.id), aggregateVersion: item.version + 1,
            type: DomainEventType.EquipmentChanged, changeKinds: ['qr_generated'],
            beforeScopes: scopeSet, afterScopes: scopeSet,
            queryKeys: equipmentQrQueryKeys(tenantId, item),
            payload: { equipoId: item.id, codigoQR },
          });
        }
        if (drafts.length > 0) {
          await emitDomainEvents(tx, tenantId, context, actorFromPrincipal(principal), drafts);
        }
        return successOutcome({ generados, yaTenian }, context.meta, 200);
      },
    });
  } catch (error) { return jsonError(toApiError(error)); }
}
