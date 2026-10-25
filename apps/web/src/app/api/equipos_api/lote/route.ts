import { NextRequest } from 'next/server';
import { EstadoOperativo, EstadoTecnico, PrincipalKind, RolEquipo } from '@prisma/client';
import { withIdempotency } from '@/lib/api/idempotency';
import { ApiError, jsonError, successOutcome, toApiError } from '@/lib/api/rest';
import {
  AggregateType, DomainEventType, type DomainEventDraft, actorFromPrincipal, emitDomainEvents,
  equipmentQueryKeys, equipmentScopes,
} from '@/lib/api/realtime-events';
import { authorize, requireTenant } from '@/lib/auth/authorize';
import { authenticateRequest } from '@/lib/auth/session';
import { assertQuotaAvailable } from '@/lib/platform/quotas';
import { generarCodigoQR } from '@/lib/qr';

export async function POST(req: NextRequest) {
  try {
    const principal = await authenticateRequest(req);
    const tenantId = requireTenant(principal);
    authorize(principal, 'ADMIN', { tenantId });
    const body = await req.json().catch(() => ({}));
    return withIdempotency({ request: req, routeId: 'equipment.batchCreate', principalKind: PrincipalKind.USER, principalId: principal.id, body,
      // cantidad llega hasta 500: emitDomainEvents hace un DomainEvent+N
      // EventDelivery por equipo creado, secuencial (appendDomainEvents no
      // batchea, necesita el eventId/orden de cada fila). Con el cupo maximo
      // esto puede acercarse o superar el timeout de transaccion por defecto
      // sin contencion real de por medio -- mismo caso que
      // platform.tenant.activate (revisión fría del ticket
      // deadlock-crear-ticket, hallazgo #1).
      retryPolicy: { txTimeoutMs: 20_000, wallClockBudgetMs: 25_000, retryOnTxTimeout: false },
      execute: async (tx, context) => {
        if ('tenantId' in body || 'tenantSlug' in body) throw new ApiError(400, 'BAD_REQUEST', 'El tenant se deriva de la sesion');
        const tipoId = Number(body.tipoId); const cantidad = Number(body.cantidad);
        if (!Number.isInteger(tipoId) || !Number.isInteger(cantidad) || cantidad < 1 || cantidad > 500) throw new ApiError(400, 'BAD_REQUEST', 'tipoId/cantidad invalidos');
        const labId = body.ubicacion?.laboratorioId ? Number(body.ubicacion.laboratorioId) : null;
        const aulaId = body.ubicacion?.aulaId ? Number(body.ubicacion.aulaId) : null;
        if (labId && aulaId) throw new ApiError(400, 'BAD_REQUEST', 'Las ubicaciones no pueden coexistir');
        const marcaId = body.marcaId ? Number(body.marcaId) : null; const modeloId = body.modeloId ? Number(body.modeloId) : null;
        const [type, brand, model, lab, classroom] = await Promise.all([
          tx.tipoEquipo.findUnique({ where: { tenantId_id: { tenantId, id: tipoId } } }),
          marcaId ? tx.marca.findUnique({ where: { tenantId_id: { tenantId, id: marcaId } } }) : null,
          modeloId ? tx.modelo.findUnique({ where: { tenantId_id: { tenantId, id: modeloId } } }) : null,
          labId ? tx.laboratorio.findUnique({ where: { tenantId_id: { tenantId, id: labId } } }) : null,
          aulaId ? tx.aula.findUnique({ where: { tenantId_id: { tenantId, id: aulaId } } }) : null,
        ]);
        if (!type || (marcaId && !brand) || (modeloId && !model) || (labId && !lab) || (aulaId && !classroom)) throw new ApiError(404, 'NOT_FOUND', 'Referencia no encontrada');
        if ((labId && !type.allowLaboratorio) || (aulaId && !type.allowAula)) throw new ApiError(409, 'CONFLICT', 'Ubicacion no permitida para el tipo');
        if (labId && type.maxPorLaboratorio) {
          const count = await tx.equipo.count({ where: { tenantId, tipoId, laboratorioId: labId } });
          if (count + cantidad > type.maxPorLaboratorio) throw new ApiError(409, 'CONFLICT', 'Cupo de laboratorio excedido');
        }
        if (aulaId && type.maxPorAula) {
          const count = await tx.equipo.count({ where: { tenantId, tipoId, aulaId } });
          if (count + cantidad > type.maxPorAula) throw new ApiError(409, 'CONFLICT', 'Cupo de aula excedido');
        }
        await assertQuotaAvailable(tx, { tenantId, dimension: 'EQUIPMENT', delta: cantidad });

        const batch = await tx.loteRegistro.create({ data: { tenantId, etiqueta: `L-${context.commandId}` } });
        const records = Array.from({ length: cantidad }, (_, index) => ({ tenantId, tipoId, marcaId, modeloId,
          estadoOperativo: Object.values(EstadoOperativo).includes(body.estadoOperativo) ? body.estadoOperativo : EstadoOperativo.INACTIVO,
          estadoTecnico: Object.values(EstadoTecnico).includes(body.estadoTecnico) ? body.estadoTecnico : EstadoTecnico.OK,
          rol: type.allowRolDocente ? body.rolDocente && index === 0 ? RolEquipo.DOCENTE : RolEquipo.ESTUDIANTE : null,
          laboratorioId: labId, aulaId, codigoQR: body.generarQR ? generarCodigoQR() : null, loteId: batch.id }));
        await tx.equipo.createMany({ data: records });
        const created = await tx.equipo.findMany({ where: { tenantId, loteId: batch.id }, orderBy: { id: 'asc' } });
        await tx.historialEquipo.createMany({ data: created.map((item) => ({ tenantId, equipoId: item.id, accion: 'CREADO',
          detalle: `Creado en lote ${batch.etiqueta}`, estadoOperativoNuevo: item.estadoOperativo, estadoTecnicoNuevo: item.estadoTecnico })) });

        // One `created` event per equipment (never a batch-level aggregate), all
        // sharing this command's correlationId. The batch places every unit in
        // the same location, so the space membership of an existing space does
        // change — but the matrix lists no Space event for batchCreate, exactly
        // as for the single create.
        const space = { laboratorio: lab ? { pisoId: lab.pisoId } : null, aula: classroom ? { pisoId: classroom.pisoId } : null };
        const drafts: DomainEventDraft[] = created.map((item) => {
          const snapshot = { ...item, ...space };
          return {
            aggregateType: AggregateType.EQUIPMENT, aggregateId: String(item.id), aggregateVersion: item.version,
            type: DomainEventType.EquipmentChanged, changeKinds: ['created'],
            beforeScopes: [], afterScopes: equipmentScopes(snapshot),
            queryKeys: equipmentQueryKeys(tenantId, snapshot),
            payload: { equipoId: item.id, loteId: batch.id, estadoOperativo: item.estadoOperativo, estadoTecnico: item.estadoTecnico,
              laboratorioId: item.laboratorioId, aulaId: item.aulaId },
          };
        });
        await emitDomainEvents(tx, tenantId, context, actorFromPrincipal(principal), drafts);
        return successOutcome({ batch, equipment: created }, context.meta, 201);
      } });
  } catch (error) { return jsonError(toApiError(error)); }
}
