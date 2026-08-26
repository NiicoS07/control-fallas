import { NextRequest } from 'next/server';
import { EstadoOperativo, EstadoTecnico, PrincipalKind, RolEquipo } from '@prisma/client';
import { withIdempotency } from '@/lib/api/idempotency';
import { ApiError, emptyOutcome, jsonError, jsonSuccess, successOutcome, toApiError } from '@/lib/api/rest';
import { applySpaceMembershipChange, orderSpaceRefs, sameSpace, spaceLayoutEventDraft, spaceRefOf } from '@/lib/api/equipment-command';
import {
  AggregateType, DomainEventType, type DomainEventDraft, actorFromPrincipal, emitDomainEvents,
  equipmentQueryKeys, equipmentScopes, equipmentTransitionQueryKeys,
} from '@/lib/api/realtime-events';
import { numericId, principalName } from '@/lib/api/ticket-command';
import { authorize, requireTenant } from '@/lib/auth/authorize';
import { authenticateRequest } from '@/lib/auth/session';
import { prisma } from '@/lib/prisma';
import { ErrorValidacionEquipo, validarCambioEstadoOperativo, validarPuedeAsignarUbicacion, validarPuedeDarDeBaja, validarUbicacionUnica } from '@/lib/validaciones-equipo';

/** The relation shape `equipmentScopes`/`equipmentQueryKeys` need for the indirect floor of `space(equipment)`. */
const withSpaceFloors = { laboratorio: { select: { pisoId: true } }, aula: { select: { pisoId: true } } } as const;

/**
 * Authentication and authorization must both resolve before any
 * `Idempotency-Key` lookup or claim, so a rejected principal contributes zero
 * command outcomes. Only the minimum snapshot the predicate needs is read here;
 * the authoritative re-read and CAS still happen inside the transaction.
 */
async function authorizeEquipmentCommand(tenantId: string, id: number) {
  const snapshot = await prisma.equipo.findUnique({
    where: { tenantId_id: { tenantId, id } },
    select: { tenantId: true, credencialDocenteId: true },
  });
  if (!snapshot) throw new ApiError(404, 'NOT_FOUND', 'Equipo no encontrado');
  return snapshot;
}

export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const principal = await authenticateRequest(req);
    const id = numericId(params.id, 'Equipo ID');
    const equipment = await prisma.equipo.findUnique({ where: { id }, include: { tipo: true, marca: true, modelo: true, laboratorio: { include: { piso: true } }, aula: { include: { piso: true } }, credencialDocente: { select: { id: true, username: true } } } });
    if (!equipment) throw new ApiError(404, 'NOT_FOUND', 'Equipo no encontrado');
    authorize(principal, 'EQUIPMENT_READ', equipment);
    return jsonSuccess(equipment);
  } catch (error) { return jsonError(toApiError(error)); }
}

export async function PUT(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const principal = await authenticateRequest(req);
    const id = numericId(params.id, 'Equipo ID');
    const tenantId = requireTenant(principal);
    authorize(principal, 'ADMIN', await authorizeEquipmentCommand(tenantId, id));
    const body = await req.json().catch(() => ({}));
    return withIdempotency({ request: req, routeId: 'equipment.update', principalKind: PrincipalKind.USER, principalId: principal.id, body,
      execute: async (tx, context) => {
        if ('tenantId' in body || 'tenantSlug' in body || '_allowSetActive' in body) throw new ApiError(400, 'BAD_REQUEST', 'Body invalido');
        const current = await tx.equipo.findUnique({
          where: { tenantId_id: { tenantId, id } },
          include: { ...withSpaceFloors, ticketItems: { where: { estado: { in: ['PENDIENTE', 'EN_REVISION'] } } } },
        });
        if (!current) throw new ApiError(404, 'NOT_FOUND', 'Equipo no encontrado');
        const tipoId = body.tipoId !== undefined ? Number(body.tipoId) : current.tipoId;
        const marcaId = body.marcaId === null ? null : body.marcaId !== undefined ? Number(body.marcaId) : current.marcaId;
        const modeloId = body.modeloId === null ? null : body.modeloId !== undefined ? Number(body.modeloId) : current.modeloId;
        const labId = body.laboratorioId === null ? null : body.laboratorioId !== undefined ? Number(body.laboratorioId) : current.laboratorioId;
        const aulaId = body.aulaId === null ? null : body.aulaId !== undefined ? Number(body.aulaId) : current.aulaId;
        const credentialId = body.credencialDocenteId === null ? null : typeof body.credencialDocenteId === 'string' ? body.credencialDocenteId : current.credencialDocenteId;
        try { validarUbicacionUnica(labId, aulaId); } catch (error) { if (error instanceof ErrorValidacionEquipo) throw new ApiError(409, 'CONFLICT', error.message); throw error; }
        const [type, brand, model, lab, classroom, credential] = await Promise.all([
          tx.tipoEquipo.findUnique({ where: { tenantId_id: { tenantId, id: tipoId } } }),
          marcaId ? tx.marca.findUnique({ where: { tenantId_id: { tenantId, id: marcaId } } }) : null,
          modeloId ? tx.modelo.findUnique({ where: { tenantId_id: { tenantId, id: modeloId } } }) : null,
          labId ? tx.laboratorio.findUnique({ where: { tenantId_id: { tenantId, id: labId } } }) : null,
          aulaId ? tx.aula.findUnique({ where: { tenantId_id: { tenantId, id: aulaId } } }) : null,
          credentialId ? tx.credencialDocente.findUnique({ where: { tenantId_id: { tenantId, id: credentialId } } }) : null,
        ]);
        if (!type || (marcaId && !brand) || (modeloId && !model) || (labId && !lab) || (aulaId && !classroom) || (credentialId && !credential)) throw new ApiError(404, 'NOT_FOUND', 'Referencia no encontrada');
        // Matrix predicate for equipment.update: "owner activo".
        if (credential && !credential.activo) throw new ApiError(409, 'CONFLICT', 'La credencial docente esta inactiva');
        const estadoOperativo = body.estadoOperativo ?? current.estadoOperativo;
        const estadoTecnico = body.estadoTecnico ?? current.estadoTecnico;
        if (!Object.values(EstadoOperativo).includes(estadoOperativo) || !Object.values(EstadoTecnico).includes(estadoTecnico)) throw new ApiError(400, 'BAD_REQUEST', 'Estado invalido');
        if (body.rol !== undefined && body.rol !== null && !Object.values(RolEquipo).includes(body.rol)) throw new ApiError(400, 'BAD_REQUEST', 'Rol invalido');
        try {
          if (estadoOperativo !== current.estadoOperativo) validarCambioEstadoOperativo(current.estadoOperativo, estadoOperativo, estadoTecnico);
          if (estadoOperativo === EstadoOperativo.DADO_BAJA) validarPuedeDarDeBaja(current);
          if (labId || aulaId) validarPuedeAsignarUbicacion({ estadoOperativo, estadoTecnico }, labId ? 'laboratorio' : 'aula');
        } catch (error) { if (error instanceof ErrorValidacionEquipo) throw new ApiError(409, 'CONFLICT', error.message); throw error; }
        // Unassignment is an explicit intent, never a side effect of a
        // pre-existing state: only a transition the body actually requests into
        // DADO_BAJA/INACTIVO clears the location. Editing the description or the
        // owner of an already-INACTIVO equipment leaves it exactly where it is.
        const requestsStatusTransition = body.estadoOperativo !== undefined && body.estadoOperativo !== current.estadoOperativo;
        const clearsLocation = requestsStatusTransition
          && [EstadoOperativo.DADO_BAJA, EstadoOperativo.INACTIVO].includes(estadoOperativo);

        // CAS on the aggregate's own version: the command bumps each affected
        // aggregate exactly once and the event carries the post-bump version.
        const cas = await tx.equipo.updateMany({ where: { tenantId, id, version: current.version }, data: {
          tipoId, marcaId, modeloId, laboratorioId: clearsLocation ? null : labId, aulaId: clearsLocation ? null : aulaId, credencialDocenteId: credentialId,
          estadoOperativo, estadoTecnico, version: { increment: 1 },
          ...(body.rol !== undefined ? { rol: body.rol } : {}),
          ...(body.descripcion !== undefined ? { descripcion: body.descripcion } : {}),
          ...(estadoOperativo === EstadoOperativo.DADO_BAJA ? { motivoBaja: String(body.motivoBaja || 'No especificado'), fechaBaja: new Date(), dadoDeBajaPor: principal.id } : {}),
        } });
        if (cas.count !== 1) throw new ApiError(409, 'CONFLICT', 'El equipo fue modificado por otra operacion, reintente');
        const updated = await tx.equipo.findUniqueOrThrow({ where: { tenantId_id: { tenantId, id } }, include: withSpaceFloors });

        const histories = [];
        if (estadoOperativo !== current.estadoOperativo) histories.push({ tenantId, equipoId: id, accion: estadoOperativo === EstadoOperativo.DADO_BAJA ? 'DADO_BAJA' : 'CAMBIO_ESTADO_OPERATIVO', responsable: principalName(principal), estadoOperativoAnterior: current.estadoOperativo, estadoOperativoNuevo: estadoOperativo });
        if (estadoTecnico !== current.estadoTecnico) histories.push({ tenantId, equipoId: id, accion: 'CAMBIO_ESTADO_TECNICO', responsable: principalName(principal), estadoTecnicoAnterior: current.estadoTecnico, estadoTecnicoNuevo: estadoTecnico });
        if (updated.laboratorioId !== current.laboratorioId || updated.aulaId !== current.aulaId) histories.push({ tenantId, equipoId: id, accion: updated.laboratorioId || updated.aulaId ? 'ASIGNADO' : 'DESASIGNADO', responsable: principalName(principal), laboratorioAnteriorId: current.laboratorioId, laboratorioNuevoId: updated.laboratorioId, aulaAnteriorId: current.aulaId, aulaNuevoId: updated.aulaId });
        if (histories.length) await tx.historialEquipo.createMany({ data: histories });

        // A single composite event carries every change kind, so the client
        // never sees Updated+Moved+OwnerChanged as separate versions.
        const oldSpace = spaceRefOf(current);
        const newSpace = spaceRefOf(updated);
        const moved = !sameSpace(oldSpace, newSpace);
        const ownerChanged = updated.credencialDocenteId !== current.credencialDocenteId;
        const statusChanged = updated.estadoOperativo !== current.estadoOperativo || updated.estadoTecnico !== current.estadoTecnico;
        const changeKinds = ['updated', ...(moved ? ['moved'] : []), ...(ownerChanged ? ['owner_changed'] : []), ...(statusChanged ? ['status'] : [])];

        const drafts: DomainEventDraft[] = [{
          aggregateType: AggregateType.EQUIPMENT, aggregateId: String(updated.id), aggregateVersion: updated.version,
          type: DomainEventType.EquipmentChanged, changeKinds,
          beforeScopes: equipmentScopes(current), afterScopes: equipmentScopes(updated),
          queryKeys: equipmentTransitionQueryKeys(tenantId, current, updated),
          payload: { equipoId: updated.id, estadoOperativo: updated.estadoOperativo, estadoTecnico: updated.estadoTecnico,
            laboratorioId: updated.laboratorioId, aulaId: updated.aulaId, credencialDocenteId: updated.credencialDocenteId },
        }];

        // Only a space whose membership really changed gets its own event; a
        // description/owner/status-only update leaves every space untouched. The
        // space being left also has the equipment's slot cleared from its
        // layoutJson in this same transaction, so the persisted grid can never
        // keep pointing at an equipment that moved away.
        if (moved) {
          for (const ref of orderSpaceRefs([oldSpace, newSpace].filter((value): value is NonNullable<typeof value> => value !== null))) {
            const leaving = sameSpace(ref, oldSpace);
            const snapshot = await applySpaceMembershipChange(tx, tenantId, ref, leaving ? { removeEquipmentId: updated.id } : {});
            drafts.push(spaceLayoutEventDraft(tenantId, ref, snapshot, {
              spaceId: ref.id, equipoId: updated.id, reason: leaving ? 'equipment_moved_out' : 'equipment_moved_in',
              layoutCleaned: snapshot.layoutCleaned,
            }));
          }
        }
        await emitDomainEvents(tx, tenantId, context, actorFromPrincipal(principal), drafts);
        // The relations above exist only to resolve the indirect floor; the
        // public response body stays the bare Equipo row it has always been.
        const { laboratorio: _lab, aula: _aula, ...equipmentRow } = updated;
        return successOutcome(equipmentRow, context.meta);
      } });
  } catch (error) { return jsonError(toApiError(error)); }
}

export async function DELETE(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const principal = await authenticateRequest(req);
    const id = numericId(params.id, 'Equipo ID');
    const tenantId = requireTenant(principal);
    authorize(principal, 'ADMIN', await authorizeEquipmentCommand(tenantId, id));
    return withIdempotency({ request: req, routeId: 'equipment.delete', principalKind: PrincipalKind.USER, principalId: principal.id, body: {},
      execute: async (tx, context) => {
        const current = await tx.equipo.findUnique({
          where: { tenantId_id: { tenantId, id } },
          include: { ...withSpaceFloors, ticketItems: { select: { id: true } } },
        });
        if (!current) throw new ApiError(404, 'NOT_FOUND', 'Equipo no encontrado');
        if (current.ticketItems.length) throw new ApiError(409, 'CONFLICT', 'No se puede eliminar un equipo con historial de tickets');
        await tx.historialEquipo.deleteMany({ where: { tenantId, equipoId: id } });
        const cas = await tx.equipo.deleteMany({ where: { tenantId, id, version: current.version } });
        if (cas.count !== 1) throw new ApiError(409, 'CONFLICT', 'El equipo fue modificado por otra operacion, reintente');

        // Tombstone at v+1 keeps the before scopes so current subscribers learn
        // the deletion, and ends with an empty audience.
        const drafts: DomainEventDraft[] = [{
          aggregateType: AggregateType.EQUIPMENT, aggregateId: String(id), aggregateVersion: current.version + 1,
          type: DomainEventType.EquipmentChanged, changeKinds: ['deleted'],
          beforeScopes: equipmentScopes(current), afterScopes: [],
          queryKeys: equipmentQueryKeys(tenantId, current),
          payload: { equipoId: id },
        }];
        const space = spaceRefOf(current);
        if (space) {
          const snapshot = await applySpaceMembershipChange(tx, tenantId, space, { removeEquipmentId: id });
          drafts.push(spaceLayoutEventDraft(tenantId, space, snapshot, {
            spaceId: space.id, equipoId: id, reason: 'equipment_deleted', layoutCleaned: snapshot.layoutCleaned,
          }));
        }
        await emitDomainEvents(tx, tenantId, context, actorFromPrincipal(principal), drafts);
        return emptyOutcome();
      } });
  } catch (error) { return jsonError(toApiError(error)); }
}
