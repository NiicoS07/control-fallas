import type { Prisma } from '@prisma/client';
import { AggregateType, DomainEventType, EventActorKind } from '@prisma/client';
import {
  appendDomainEvents,
  type DomainEventDraft,
  type EventScope,
} from '@control-fallas/realtime-server';
import type { CommandContext } from './idempotency';
import type { AuthenticatedPrincipal } from '@/lib/auth/session';
import { queryKeys } from '@/lib/realtime/query-keys';

export { AggregateType, DomainEventType, EventActorKind };
export type { DomainEventDraft };

/**
 * Route-facing scope/query-key/actor builders named after the operational
 * contract matrix's per-family columns, wrapping the raw `EventScope`/
 * `TenantRoom` grammar from ticket 0/2 (`@control-fallas/realtime-server`).
 */
export const scopes = {
  roleAdmin: (): EventScope => ({ family: 'automatic', roomType: 'role', role: 'admin' }),
  roleSupport: (): EventScope => ({ family: 'automatic', roomType: 'role', role: 'support' }),
  user: (id: string): EventScope => ({ family: 'automatic', roomType: 'identity', principalType: 'user', principalId: id }),
  credential: (id: string): EventScope => ({ family: 'automatic', roomType: 'identity', principalType: 'credential', principalId: id }),
  tickets: (): EventScope => ({ family: 'subscribe', scopeType: 'tickets' }),
  map: (): EventScope => ({ family: 'subscribe', scopeType: 'map' }),
  ticket: (id: string | number): EventScope => ({ family: 'subscribe', scopeType: 'ticket', resourceId: String(id) }),
  equipment: (id: string | number): EventScope => ({ family: 'subscribe', scopeType: 'equipment', resourceId: String(id) }),
  lab: (id: string | number): EventScope => ({ family: 'subscribe', scopeType: 'lab', resourceId: String(id) }),
  classroom: (id: string | number): EventScope => ({ family: 'subscribe', scopeType: 'classroom', resourceId: String(id) }),
  floor: (id: string | number): EventScope => ({ family: 'subscribe', scopeType: 'floor', resourceId: String(id) }),
};

/** Dedupes scope arrays by canonical (family, scopeType/roomType, id) identity before handing them to appendDomainEvents. */
export function baseScopes(...values: EventScope[]): EventScope[] {
  const seen = new Map<string, EventScope>();
  for (const s of values) {
    const key = s.family === 'subscribe'
      ? `subscribe:${s.scopeType}:${s.resourceId ?? ''}`
      : s.roomType === 'role'
        ? `role:${s.role}`
        : `identity:${s.principalType}:${s.principalId}`;
    seen.set(key, s);
  }
  return [...seen.values()];
}

export { queryKeys };

type TicketLike = { id: number; reportadoPor: string | null; asignadoA: string | null; asignaciones?: { usuarioId: string }[] };

/** `[] -> RA,RS,ST,C(rep),T(t)` plus assignee, per the tickets row of the operational contract matrix. */
export function ticketScopes(ticket: TicketLike): EventScope[] {
  return baseScopes(
    scopes.roleAdmin(),
    scopes.roleSupport(),
    scopes.tickets(),
    scopes.ticket(ticket.id),
    ...(ticket.reportadoPor ? [scopes.credential(ticket.reportadoPor)] : []),
    ...(ticket.asignadoA ? [scopes.user(ticket.asignadoA)] : []),
    ...(ticket.asignaciones ?? []).map(a => scopes.user(a.usuarioId)),
  );
}

export function ticketQueryKeys(tenantId: string, ticket: TicketLike): string[] {
  return [
    queryKeys.ticketsList(tenantId),
    queryKeys.ticketDetail(tenantId, ticket.id),
    queryKeys.ticketsMine(tenantId, ticket.reportadoPor ?? ''),
    queryKeys.ticketsAssigned(tenantId, ticket.asignadoA ?? ''),
    ...(ticket.asignaciones ?? []).map(a => queryKeys.ticketsAssigned(tenantId, a.usuarioId)),
  ].filter(Boolean);
}

/** TicketItemChanged invalidates only the owning ticket detail (TD) per the exact oracle. */
export function ticketItemQueryKeys(tenantId: string, ticketId: string | number): string[] {
  return [queryKeys.ticketDetail(tenantId, ticketId)];
}

type EquipmentLike = {
  id: number;
  credencialDocenteId: string | null;
  laboratorioId: number | null;
  aulaId: number | null;
  laboratorio?: { pisoId: number | null } | null;
  aula?: { pisoId: number | null } | null;
};

/** `RA,RS,E,owner?,space?,SM` per the equipos/espacios row of the operational contract matrix. */
export function equipmentScopes(equipo: EquipmentLike): EventScope[] {
  return baseScopes(
    scopes.roleAdmin(),
    scopes.roleSupport(),
    scopes.equipment(equipo.id),
    scopes.map(),
    ...(equipo.credencialDocenteId ? [scopes.credential(equipo.credencialDocenteId)] : []),
    ...(equipo.laboratorioId ? [scopes.lab(equipo.laboratorioId)] : []),
    ...(equipo.aulaId ? [scopes.classroom(equipo.aulaId)] : []),
    ...(equipo.laboratorio?.pisoId ? [scopes.floor(equipo.laboratorio.pisoId)] : []),
    ...(equipo.aula?.pisoId ? [scopes.floor(equipo.aula.pisoId)] : []),
  );
}

/** Stable dedupe preserving first-seen order; every canonical builder ends here. */
function dedupe(values: string[]): string[] {
  return [...new Set(values.filter(Boolean))];
}

function floorsOf(equipo: EquipmentLike): (number | null | undefined)[] {
  return [equipo.laboratorio?.pisoId, equipo.aula?.pisoId];
}

/**
 * The canonical `queryKeys` array for an Equipment event, frozen verbatim by
 * `operation-fixtures-v1.json`: the acceptance oracle folds this array into the
 * canonical EventFrame hash, so its *order* is normative, not just its
 * membership. Grouping is by field, old snapshot before new one within each
 * group: EK, ED, EM(old), EM(new), lab(old), lab(new), classroom(old),
 * classroom(new), floor(old), floor(new), MK.
 */
export function equipmentTransitionQueryKeys(
  tenantId: string,
  before: EquipmentLike,
  after: EquipmentLike,
): string[] {
  return dedupe([
    queryKeys.equipmentList(tenantId),
    queryKeys.equipmentDetail(tenantId, after.id),
    queryKeys.equipmentMine(tenantId, before.credencialDocenteId ?? ''),
    queryKeys.equipmentMine(tenantId, after.credencialDocenteId ?? ''),
    ...[before.laboratorioId, after.laboratorioId].map((id) => (id ? queryKeys.labLayout(tenantId, id) : '')),
    ...[before.aulaId, after.aulaId].map((id) => (id ? queryKeys.classroomLayout(tenantId, id) : '')),
    ...[...floorsOf(before), ...floorsOf(after)].map((id) => (id ? queryKeys.floorLayout(tenantId, id) : '')),
    queryKeys.mapGlobal(tenantId),
  ]);
}

/** A producer that does not move or reassign the equipment: before and after are the same snapshot. */
export function equipmentQueryKeys(tenantId: string, equipo: EquipmentLike): string[] {
  return equipmentTransitionQueryKeys(tenantId, equipo, equipo);
}

/**
 * `equipment.qrPdf` is the one Equipment producer whose invalidation set is
 * narrower than its audience: the matrix limits it to EK/ED/EM and explicitly
 * excludes layout/map, because printing a label moves no equipment.
 */
export function equipmentQrQueryKeys(tenantId: string, equipo: EquipmentLike): string[] {
  return [
    queryKeys.equipmentList(tenantId),
    queryKeys.equipmentDetail(tenantId, equipo.id),
    queryKeys.equipmentMine(tenantId, equipo.credencialDocenteId ?? ''),
  ].filter(Boolean);
}

type SpaceLike = { id: number; pisoId?: number | null };

/** `[] -> RA,RS,{lab|classroom}(id),P?,SM` per the espacios rows of the operational contract matrix. */
export function spaceScopes(kind: 'lab' | 'classroom', space: SpaceLike): EventScope[] {
  return baseScopes(
    scopes.roleAdmin(),
    scopes.roleSupport(),
    scopes.map(),
    kind === 'lab' ? scopes.lab(space.id) : scopes.classroom(space.id),
    ...(space.pisoId ? [scopes.floor(space.pisoId)] : []),
  );
}

/** Same canonical grouping as Equipment: own layout key, floor(old), floor(new), MK. */
export function spaceTransitionQueryKeys(
  tenantId: string,
  kind: 'lab' | 'classroom',
  before: SpaceLike,
  after: SpaceLike,
): string[] {
  return dedupe([
    kind === 'lab' ? queryKeys.labLayout(tenantId, after.id) : queryKeys.classroomLayout(tenantId, after.id),
    ...[before.pisoId, after.pisoId].map((id) => (id ? queryKeys.floorLayout(tenantId, id) : '')),
    queryKeys.mapGlobal(tenantId),
  ]);
}

export function spaceQueryKeys(tenantId: string, kind: 'lab' | 'classroom', space: SpaceLike): string[] {
  return spaceTransitionQueryKeys(tenantId, kind, space, space);
}

/** `[] -> RA,RS,P,SM`; a floor has no parent space of its own. */
export function floorScopes(floorId: number): EventScope[] {
  return baseScopes(scopes.roleAdmin(), scopes.roleSupport(), scopes.map(), scopes.floor(floorId));
}

export function floorQueryKeys(tenantId: string, floorId: number): string[] {
  return [queryKeys.floorLayout(tenantId, floorId), queryKeys.mapGlobal(tenantId)];
}

type UserLike = { id: string; rol: string; activo: boolean };

/**
 * `[] -> RA,U`; `RS` joins only while this specific user is an active
 * SOPORTE_TECNICO — unlike Equipment/Space, `role:support` here is not a
 * static broadcast room but conditional on the aggregate's own state, per the
 * usuarios row of the operational contract matrix.
 */
export function userScopes(user: UserLike): EventScope[] {
  return baseScopes(
    scopes.roleAdmin(),
    ...(user.rol === 'SOPORTE_TECNICO' && user.activo ? [scopes.roleSupport()] : []),
    scopes.user(user.id),
  );
}

export function userQueryKeys(tenantId: string): string[] {
  return [queryKeys.adminUsers(tenantId)];
}

/**
 * An active desktop credential is also present in its own automatic room.
 * Once disabled, only administrators must receive the invalidation, otherwise
 * the revoked credential would still be able to observe its own transition.
 */
export function credentialScopes(credential: { id: string; activo: boolean }): EventScope[] {
  return baseScopes(
    scopes.roleAdmin(),
    ...(credential.activo ? [scopes.credential(credential.id)] : []),
  );
}

export function credentialQueryKeys(tenantId: string): string[] {
  return [queryKeys.adminCredentials(tenantId)];
}

/** `setActive` also invalidates the credential's own filtered ticket/equipment views (`CK,TM,EM`). */
export function credentialActivationQueryKeys(tenantId: string, credentialId: string): string[] {
  return [
    queryKeys.adminCredentials(tenantId),
    queryKeys.ticketsMine(tenantId, credentialId),
    queryKeys.equipmentMine(tenantId, credentialId),
  ];
}

/**
 * `[] -> RA,RS`: un registro de mantención solo le interesa a soporte y
 * administración, que son justamente las salas automáticas de rol que el
 * worker une en el handshake. Por eso esta familia no necesita un `scopeType`
 * nuevo ni un cambio en el worker ni en los clientes.
 */
export function maintenanceScopes(): EventScope[] {
  return baseScopes(scopes.roleAdmin(), scopes.roleSupport());
}

/** El panel, la lista y —si la mantención es de un equipo— su historial. */
export function maintenanceQueryKeys(tenantId: string, equipoIds: (number | null | undefined)[] = []): string[] {
  return [
    queryKeys.maintenanceList(tenantId),
    queryKeys.maintenanceSummary(tenantId),
    ...equipoIds.map((id) => (id ? queryKeys.maintenanceByEquipment(tenantId, id) : '')),
    ...equipoIds.map((id) => (id ? queryKeys.equipmentDetail(tenantId, id) : '')),
  ].filter(Boolean);
}

export function maintenanceCategoryQueryKeys(tenantId: string): string[] {
  return [queryKeys.maintenanceCategories(tenantId), queryKeys.maintenanceSummary(tenantId)];
}

/**
 * `[] -> RA,RS`: igual que las mantenciones, una campaña de requerimientos
 * solo le interesa a soporte y administración — las dos salas automáticas de
 * rol que el worker une en el handshake. Acá además es una regla del dominio y
 * no una conveniencia: la credencial de sala no debe recibir ni la
 * invalidación, porque el docente no tiene acceso al módulo.
 */
export function requirementScopes(): EventScope[] {
  return baseScopes(scopes.roleAdmin(), scopes.roleSupport());
}

/**
 * La lista de campañas y, cuando el cambio es de una campaña concreta, su
 * detalle y su consolidado. `campanaId` omitido deja solo la lista (nada más
 * que invalidar: la campaña todavía no existe o acaba de desaparecer).
 */
export function requirementQueryKeys(tenantId: string, campanaId?: number | null): string[] {
  return [
    queryKeys.requirementCampaigns(tenantId),
    ...(campanaId
      ? [queryKeys.requirementCampaign(tenantId, campanaId), queryKeys.requirementConsolidated(tenantId, campanaId)]
      : []),
  ];
}

export function actorFromPrincipal(principal: AuthenticatedPrincipal): { kind: EventActorKind; id: string; role?: string } {
  return principal.kind === 'USER'
    ? { kind: EventActorKind.USER, id: principal.id, role: principal.role }
    : { kind: EventActorKind.DESKTOP_CREDENTIAL, id: principal.id };
}

/** PushDevice rows owned by active SOPORTE_TECNICO users in the tenant — the audience for Ticket-created FCM per the matrix. */
export async function activeSupportFcmTargets(
  tx: Prisma.TransactionClient,
  tenantId: string,
  ttlMs: number,
): Promise<{ pushDeviceId: string; expectedUserId: string; expiresAt: Date }[]> {
  const now = new Date();
  const expiresAt = new Date(now.getTime() + ttlMs);
  const devices = await tx.pushDevice.findMany({
    where: {
      tenantId,
      state: 'ACTIVE',
      leaseExpiresAt: { gt: now },
      expectedUser: { tenantId, activo: true, rol: 'SOPORTE_TECNICO' },
    },
    select: { id: true, expectedUserId: true },
  });
  return devices.map((d) => ({ pushDeviceId: d.id, expectedUserId: d.expectedUserId, expiresAt }));
}

export async function supportFcmTargetsForUser(
  tx: Prisma.TransactionClient,
  tenantId: string,
  expectedUserId: string,
  ttlMs: number,
): Promise<{ pushDeviceId: string; expectedUserId: string; expiresAt: Date }[]> {
  const now = new Date();
  const expiresAt = new Date(now.getTime() + ttlMs);
  const devices = await tx.pushDevice.findMany({
    where: {
      tenantId,
      expectedUserId,
      state: 'ACTIVE',
      leaseExpiresAt: { gt: now },
      expectedUser: { tenantId, activo: true, rol: 'SOPORTE_TECNICO' },
    },
    select: { id: true, expectedUserId: true },
  });
  return devices.map((d) => ({ pushDeviceId: d.id, expectedUserId: d.expectedUserId, expiresAt }));
}

/** Thin wrapper over `appendDomainEvents` binding tenantId/commandId/correlationId from the command context. */
export async function emitDomainEvents(
  tx: Prisma.TransactionClient,
  tenantId: string,
  context: CommandContext,
  actor: { kind: EventActorKind; id: string; role?: string },
  events: DomainEventDraft[],
) {
  if (!events.length) return [];
  return appendDomainEvents(tx, {
    tenantId,
    commandId: context.commandId,
    correlationId: context.correlationId,
    actor,
    events,
  });
}
