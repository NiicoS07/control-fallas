import { EstadoOperativo, type Prisma } from '@prisma/client';
import { ApiError } from './rest';
import {
  AggregateType,
  DomainEventType,
  type DomainEventDraft,
  floorQueryKeys,
  floorScopes,
  equipmentScopes,
  equipmentTransitionQueryKeys,
  spaceQueryKeys,
  spaceScopes,
} from './realtime-events';

/**
 * The space an equipment occupies. `Equipo` can hold at most one of
 * `laboratorioId`/`aulaId` (enforced by `validarUbicacionUnica`), so a single
 * ref describes the whole location.
 */
export type SpaceRef = { kind: 'lab' | 'classroom'; id: number };

export function spaceRefOf(equipo: { laboratorioId: number | null; aulaId: number | null }): SpaceRef | null {
  if (equipo.laboratorioId) return { kind: 'lab', id: equipo.laboratorioId };
  if (equipo.aulaId) return { kind: 'classroom', id: equipo.aulaId };
  return null;
}

export function sameSpace(a: SpaceRef | null, b: SpaceRef | null): boolean {
  if (!a || !b) return a === b;
  return a.kind === b.kind && a.id === b.id;
}

/**
 * `layoutJson` embeds a full snapshot of each slot's `equipo` (including
 * estadoTecnico/estadoOperativo) as of whenever the layout was last saved
 * from the editor — it is never re-synced when the equipo changes through
 * any other path (tickets, repairs, etc). Reading it verbatim serves stale
 * status forever. Replace each slot's embedded equipo with the live row
 * (keyed by slot.equipoId) before returning the layout to any client.
 */
export function hydrateLayoutEquipos(layoutJson: unknown, equiposById: Map<number, unknown>): unknown {
  if (!Array.isArray(layoutJson)) return layoutJson;
  return layoutJson.map((row) =>
    Array.isArray(row)
      ? row.map((slot) => {
          if (slot && typeof slot === 'object' && 'equipoId' in slot && (slot as any).equipoId != null) {
            const fresh = equiposById.get(Number((slot as any).equipoId));
            if (fresh) return { ...slot, equipo: fresh };
            // A stale slot must never disclose equipment outside this space.
            const { equipo: _equipo, equipoId: _equipoId, ...empty } = slot as Record<string, unknown>;
            return empty;
          }
          return slot;
        })
      : row,
  );
}

/** Best-effort scan for a read path: unlike `equipmentSlotsInLayout` (write-path grammar check), this never throws on malformed layout data. */
function layoutEquipoIds(layoutJson: unknown): number[] {
  if (!Array.isArray(layoutJson)) return [];
  const ids = new Set<number>();
  for (const row of layoutJson) {
    if (!Array.isArray(row)) continue;
    for (const slot of row) {
      if (!slot || typeof slot !== 'object' || (slot as any).equipoId == null) continue;
      const id = Number((slot as any).equipoId);
      if (Number.isInteger(id)) ids.add(id);
    }
  }
  return [...ids];
}

/** Full shape `hydrateLayoutEquipos` embeds per slot, matching the single-space detail routes (`laboratorios/[id]`, `aulas/[id]`). */
export const equipmentHydrationInclude = {
  tipo: true, marca: true, modelo: true, credencialDocente: { select: { id: true, username: true } },
} satisfies Prisma.EquipoInclude;

/**
 * Hydrates `layoutJson` across many spaces (labs or aulas) with a single
 * `equipo.findMany`, keyed by every `equipoId` referenced in their layouts —
 * not by each space's own `equipos` relation, so an equipo whose layout slot
 * is stale relative to its current location still resolves to the live row.
 * Avoids the N+1 a per-space hydration would cost on a list endpoint.
 */
export async function hydrateSpacesLayout<T extends { layoutJson: unknown }>(
  tx: { equipo: { findMany: (args: any) => Promise<any[]> } },
  tenantId: string,
  spaces: T[],
  laboratorioId?: number | null,
): Promise<T[]> {
  const ids = new Set<number>();
  for (const space of spaces) for (const id of layoutEquipoIds(space.layoutJson)) ids.add(id);
  if (ids.size === 0) return spaces;
  const equipos = await tx.equipo.findMany({ where: { tenantId, id: { in: [...ids] }, ...(laboratorioId != null ? { laboratorioId } : {}) }, include: equipmentHydrationInclude });
  const equiposById = new Map(equipos.map((equipo) => [equipo.id, equipo]));
  return spaces.map((space) => ({ ...space, layoutJson: hydrateLayoutEquipos(space.layoutJson, equiposById) }));
}

/** Resolve laboratory ownership without depending on any equipment. */
export async function spaceCredentialId(
  tx: Pick<Prisma.TransactionClient, 'credencialDocente'>,
  tenantId: string,
  space: SpaceRef | null,
): Promise<string | null> {
  if (!space || space.kind !== 'lab') return null;
  const owner = await tx.credencialDocente.findUnique({
    where: { tenantId_laboratorioId: { tenantId, laboratorioId: space.id } },
    select: { id: true },
  });
  return owner?.id ?? null;
}

/**
 * Deterministic lock order for the space rows a single command touches, so two
 * concurrent equipment moves between the same pair of spaces can never deadlock
 * inside their Serializable transactions.
 */
export function orderSpaceRefs(refs: SpaceRef[]): SpaceRef[] {
  return [...refs].sort((a, b) => (a.kind === b.kind ? a.id - b.id : a.kind.localeCompare(b.kind)));
}

/** Parsea `body.confirmUnassign` para el PUT de layout: `undefined` si el campo no vino (contrato viejo, sin chequeo), un array de enteros si vino. */
export function parseConfirmedUnassignIds(body: Record<string, unknown>): number[] | undefined {
  if (body.confirmUnassign === undefined) return undefined;
  if (!Array.isArray(body.confirmUnassign)) throw new ApiError(400, 'BAD_REQUEST', 'confirmUnassign debe ser un arreglo de equipoId');
  return body.confirmUnassign.map((value) => {
    const id = Number(value);
    if (!Number.isInteger(id) || id <= 0) throw new ApiError(400, 'BAD_REQUEST', 'confirmUnassign debe ser un arreglo de equipoId');
    return id;
  });
}

type Grid = Record<string, unknown>[][];

function asGrid(layout: unknown): Grid | null {
  if (!Array.isArray(layout)) return null;
  if (!layout.every((row) => Array.isArray(row))) return null;
  return layout as Grid;
}

type LayoutSlot = { equipoId: number; slot: Record<string, unknown> };

/** Parses the public layout grammar without trusting nested equipment payloads. */
export function equipmentSlotsInLayout(layout: unknown): LayoutSlot[] {
  if (layout === null) return [];
  const grid = asGrid(layout);
  if (!grid) throw new ApiError(400, 'BAD_REQUEST', 'layoutJson debe ser una grilla');
  const seen = new Set<number>();
  const slots: LayoutSlot[] = [];
  for (const row of grid) {
    for (const slot of row) {
      if (!slot || slot.equipoId === undefined || slot.equipoId === null) continue;
      const equipoId = Number(slot.equipoId);
      if (!Number.isInteger(equipoId) || equipoId <= 0) throw new ApiError(400, 'BAD_REQUEST', 'equipoId invalido en layoutJson');
      if (seen.has(equipoId)) throw new ApiError(409, 'CONFLICT', 'Un equipo no puede ocupar mas de un slot');
      const nestedId = slot.equipo && typeof slot.equipo === 'object'
        ? Number((slot.equipo as Record<string, unknown>).id)
        : equipoId;
      if (nestedId !== equipoId) throw new ApiError(409, 'CONFLICT', 'El payload del slot no coincide con equipoId');
      seen.add(equipoId);
      slots.push({ equipoId, slot });
    }
  }
  return slots;
}

type AtomicSpaceRow = {
  id: number;
  nombre: string;
  numero: string | null;
  pisoId: number | null;
  layoutJson: Prisma.JsonValue | null;
  version: number;
};

type AtomicEquipment = {
  id: number;
  version: number;
  codigoQR: string | null;
  estadoOperativo: EstadoOperativo;
  estadoTecnico: 'OK' | 'FALLA_REPORTADA' | 'EN_REPARACION' | 'REPARADO';
  laboratorioId: number | null;
  aulaId: number | null;
  credencialDocenteId: string | null;
  tipoId: number;
  rol: 'ESTUDIANTE' | 'DOCENTE' | null;
  tipo: {
    nombre: string;
    allowLaboratorio: boolean;
    allowAula: boolean;
    maxPorLaboratorio: number | null;
    maxPorAula: number | null;
  };
  laboratorio: { pisoId: number | null } | null;
  aula: { pisoId: number | null } | null;
  credencialDocente: { username: string } | null;
};

/** Forma que el cliente (layout-equipment-impact.ts) espera en `details.equiposDesasignados`. */
export type EquipoDesasignadoResumen = {
  id: number;
  codigoQR: string | null;
  tipoNombre: string;
  rol: 'ESTUDIANTE' | 'DOCENTE' | null;
  credencialDocenteId: string | null;
  credencialUsername: string | null;
};

function resumenEquipoDesasignado(item: AtomicEquipment): EquipoDesasignadoResumen {
  return {
    id: item.id,
    codigoQR: item.codigoQR,
    tipoNombre: item.tipo.nombre,
    rol: item.rol,
    credencialDocenteId: item.credencialDocenteId,
    credencialUsername: item.credencialDocente?.username ?? null,
  };
}

export type AtomicLayoutResult = {
  updated: AtomicSpaceRow;
  drafts: DomainEventDraft[];
  affectedEquipmentIds: number[];
};

function validateSlotCompatibility(kind: 'lab' | 'classroom', item: AtomicEquipment, slot: Record<string, unknown>): void {
  const slotType = typeof slot.type === 'string' ? slot.type : '';
  if (kind === 'lab') {
    if (slotType === 'PASILLO' || slotType === 'BLOQUEADO') throw new ApiError(409, 'CONFLICT', 'El slot no admite equipos');
    if (slotType === 'DOCENTE' && item.rol !== 'DOCENTE') throw new ApiError(409, 'CONFLICT', 'El slot requiere un equipo docente');
    if (slotType === 'ESTUDIANTE' && item.rol === 'DOCENTE') throw new ApiError(409, 'CONFLICT', 'El equipo docente requiere un slot docente');
    if (slotType === 'PROYECTOR' && !item.tipo.nombre.toLowerCase().includes('proyector')) throw new ApiError(409, 'CONFLICT', 'El slot requiere un proyector');
  } else if (slotType !== 'PROYECTOR' || !item.tipo.nombre.toLowerCase().includes('proyector')) {
    throw new ApiError(409, 'CONFLICT', 'El aula solo admite proyectores en slots de proyector');
  }
}

/**
 * Authoritative compound command for Laboratory/Aula layout PUTs. The proposed
 * grid owns membership: equipment entering the grid is assigned/activated,
 * equipment that was assigned to the target but leaves the grid is unassigned
 * (ACTIVO -> INACTIVO), and any previous space grid is cleaned atomically.
 */
export async function applyAuthoritativeEquipmentLayout(
  tx: Prisma.TransactionClient,
  input: {
    tenantId: string;
    kind: 'lab' | 'classroom';
    current: AtomicSpaceRow;
    next: { nombre: string; numero: string | null; pisoId: number | null; layoutJson: unknown };
    responsible: string;
    // Equipos que el cliente ya mostro y confirmo que este guardado va a
    // desasignar. `undefined` (el campo no vino en el body) deja el comando
    // igual que siempre, para no romper a los demas llamadores (equipos/page
    // y similares) que ya expresan la intencion completa en el grid mismo y
    // no tienen el problema de foto vieja que este chequeo resuelve. Un
    // array (incluso vacio) activa la verificacion: todo equipo que la
    // membresia REAL de la base vaya a desasignar de este espacio tiene que
    // estar en esta lista, o el comando entero se rechaza antes de escribir
    // nada.
    confirmedUnassignIds?: number[];
  },
): Promise<AtomicLayoutResult> {
  const { tenantId, kind, current, next } = input;
  const targetRef: SpaceRef = { kind, id: current.id };
  const previousSlots = equipmentSlotsInLayout(current.layoutJson);
  const proposedSlots = equipmentSlotsInLayout(next.layoutJson);
  const previousLayoutIds = new Set(previousSlots.map(({ equipoId }) => equipoId));
  const proposedById = new Map(proposedSlots.map((entry) => [entry.equipoId, entry.slot]));

  const currentMembers = await tx.equipo.findMany({
    where: kind === 'lab' ? { tenantId, laboratorioId: current.id } : { tenantId, aulaId: current.id },
    select: { id: true },
  });
  const candidateIds = [...new Set([
    ...previousLayoutIds,
    ...proposedById.keys(),
    ...currentMembers.map(({ id }) => id),
  ])].sort((a, b) => a - b);

  // PostgreSQL row locks are taken in the same ID order every time. The later
  // updateMany calls still carry version CAS so writers outside this command
  // family cannot silently overwrite the snapshots.
  if (candidateIds.length) {
    await tx.$queryRaw`SELECT id FROM "Equipo" WHERE "tenantId" = ${tenantId} AND id = ANY(${candidateIds}::int[]) ORDER BY id FOR UPDATE`;
  }
  const equipment = candidateIds.length ? await tx.equipo.findMany({
    where: { tenantId, id: { in: candidateIds } },
    include: {
      tipo: { select: { nombre: true, allowLaboratorio: true, allowAula: true, maxPorLaboratorio: true, maxPorAula: true } },
      laboratorio: { select: { pisoId: true } },
      aula: { select: { pisoId: true } },
      credencialDocente: { select: { username: true } },
    },
    orderBy: { id: 'asc' },
  }) as AtomicEquipment[] : [];
  if (equipment.length !== candidateIds.length) throw new ApiError(404, 'NOT_FOUND', 'Equipo de layout no encontrado');

  const byId = new Map(equipment.map((item) => [item.id, item]));
  const capacity = new Map<number, { count: number; max: number | null }>();
  for (const [equipmentId, slot] of proposedById) {
    const item = byId.get(equipmentId)!;
    if ((kind === 'lab' && !item.tipo.allowLaboratorio) || (kind === 'classroom' && !item.tipo.allowAula)) {
      throw new ApiError(409, 'CONFLICT', 'Ubicacion no permitida para el tipo de equipo');
    }
    if (item.estadoOperativo === EstadoOperativo.DADO_BAJA) throw new ApiError(409, 'CONFLICT', 'No se puede asignar un equipo dado de baja');
    if (item.estadoTecnico === 'FALLA_REPORTADA' || item.estadoTecnico === 'EN_REPARACION') {
      throw new ApiError(409, 'CONFLICT', 'No se puede asignar un equipo con falla activa');
    }
    validateSlotCompatibility(kind, item, slot);
    const max = kind === 'lab' ? item.tipo.maxPorLaboratorio : item.tipo.maxPorAula;
    const entry = capacity.get(item.tipoId) ?? { count: 0, max };
    entry.count += 1;
    capacity.set(item.tipoId, entry);
  }
  for (const { count, max } of capacity.values()) {
    if (max !== null && count > max) throw new ApiError(409, 'CONFLICT', 'Cupo de ubicacion excedido');
  }

  type EquipmentPlan = { before: AtomicEquipment; after: AtomicEquipment; locationChanged: boolean; statusChanged: boolean };
  const plans: EquipmentPlan[] = [];
  const oldSpaceRemovals = new Map<string, { ref: SpaceRef; equipmentIds: number[] }>();
  for (const item of equipment) {
    const beforeRef = spaceRefOf(item);
    const proposed = proposedById.has(item.id);
    let afterRef = beforeRef;
    if (proposed) afterRef = targetRef;
    else if (sameSpace(beforeRef, targetRef)) afterRef = null;

    let estadoOperativo = item.estadoOperativo;
    if (proposed && !sameSpace(beforeRef, targetRef) && estadoOperativo === EstadoOperativo.INACTIVO) estadoOperativo = EstadoOperativo.ACTIVO;
    if (!proposed && sameSpace(beforeRef, targetRef) && estadoOperativo === EstadoOperativo.ACTIVO) estadoOperativo = EstadoOperativo.INACTIVO;
    const locationChanged = !sameSpace(beforeRef, afterRef);
    const statusChanged = estadoOperativo !== item.estadoOperativo;
    if (!locationChanged && !statusChanged) continue;

    const after = {
      ...item,
      version: item.version + 1,
      credencialDocenteId: await spaceCredentialId(tx, tenantId, afterRef),
      estadoOperativo,
      laboratorioId: afterRef?.kind === 'lab' ? afterRef.id : null,
      aulaId: afterRef?.kind === 'classroom' ? afterRef.id : null,
      laboratorio: afterRef?.kind === 'lab'
        ? { pisoId: afterRef.id === current.id && kind === 'lab' ? next.pisoId : null }
        : null,
      aula: afterRef?.kind === 'classroom'
        ? { pisoId: afterRef.id === current.id && kind === 'classroom' ? next.pisoId : null }
        : null,
    } satisfies AtomicEquipment;
    plans.push({ before: item, after, locationChanged, statusChanged });

    if (locationChanged && beforeRef && !sameSpace(beforeRef, targetRef)) {
      const key = `${beforeRef.kind}:${beforeRef.id}`;
      const group = oldSpaceRemovals.get(key) ?? { ref: beforeRef, equipmentIds: [] };
      group.equipmentIds.push(item.id);
      oldSpaceRemovals.set(key, group);
    }
  }

  // Fuente de verdad del impacto: no lo que el cliente creia saber al cargar
  // el editor (su layoutJson pudo nunca haber visto un equipo asignado por
  // FK directa, o quedar viejo si otro guardado se commiteo despues), sino
  // los equipos que esta misma transaccion -- contra la membresia real de la
  // tabla Equipo, recien leida arriba -- va a sacar de este espacio. Antes
  // de escribir nada: si el cliente opto por el contrato estricto
  // (`confirmedUnassignIds` presente) y la realidad desasigna a alguien que
  // no confirmo, se rechaza el comando completo en vez de hacerlo en
  // silencio.
  if (input.confirmedUnassignIds !== undefined) {
    const realUnassignedIds = plans
      .filter((plan) => sameSpace(spaceRefOf(plan.before), targetRef) && !sameSpace(spaceRefOf(plan.after), targetRef))
      .map((plan) => plan.before.id);
    const confirmed = new Set(input.confirmedUnassignIds);
    const sinConfirmar = realUnassignedIds.filter((id) => !confirmed.has(id));
    if (sinConfirmar.length) {
      throw new ApiError(409, 'LAYOUT_IMPACT_MISMATCH', 'Este guardado desasignaria equipos que no fueron confirmados', {
        equiposDesasignados: realUnassignedIds.map((id) => resumenEquipoDesasignado(byId.get(id)!)),
      });
    }
  }

  const equipmentDrafts: DomainEventDraft[] = [];
  for (const plan of plans.sort((a, b) => a.before.id - b.before.id)) {
    const cas = await tx.equipo.updateMany({
      where: { tenantId, id: plan.before.id, version: plan.before.version },
      data: {
        laboratorioId: plan.after.laboratorioId,
        aulaId: plan.after.aulaId,
        estadoOperativo: plan.after.estadoOperativo,
        version: { increment: 1 },
      },
    });
    if (cas.count !== 1) throw new ApiError(409, 'CONFLICT', 'El equipo fue modificado por otra operacion, reintente');
    const changeKinds = ['updated', ...(plan.locationChanged ? ['moved'] : []), ...(plan.statusChanged ? ['status'] : [])];
    equipmentDrafts.push({
      aggregateType: AggregateType.EQUIPMENT,
      aggregateId: String(plan.after.id),
      aggregateVersion: plan.after.version,
      type: DomainEventType.EquipmentChanged,
      changeKinds,
      beforeScopes: equipmentScopes(plan.before),
      afterScopes: equipmentScopes(plan.after),
      queryKeys: equipmentTransitionQueryKeys(tenantId, plan.before, plan.after),
      payload: {
        equipoId: plan.after.id,
        estadoOperativo: plan.after.estadoOperativo,
        estadoTecnico: plan.after.estadoTecnico,
        laboratorioId: plan.after.laboratorioId,
        aulaId: plan.after.aulaId,
        credencialDocenteId: plan.after.credencialDocenteId,
      },
    });
    await tx.historialEquipo.createMany({ data: [
      ...(plan.locationChanged ? [{
        tenantId, equipoId: plan.after.id, accion: plan.after.laboratorioId || plan.after.aulaId ? 'ASIGNADO' : 'DESASIGNADO',
        responsable: input.responsible,
        laboratorioAnteriorId: plan.before.laboratorioId, laboratorioNuevoId: plan.after.laboratorioId,
        aulaAnteriorId: plan.before.aulaId, aulaNuevoId: plan.after.aulaId,
      }] : []),
      ...(plan.statusChanged ? [{
        tenantId, equipoId: plan.after.id, accion: 'CAMBIO_ESTADO_OPERATIVO', responsable: input.responsible,
        estadoOperativoAnterior: plan.before.estadoOperativo, estadoOperativoNuevo: plan.after.estadoOperativo,
      }] : []),
    ] });
  }

  const oldSpaceDrafts: DomainEventDraft[] = [];
  const orderedOldSpaces = orderSpaceRefs([...oldSpaceRemovals.values()].map(({ ref }) => ref));
  const targetOrderKey = `${kind}:${current.id}`;
  const spaceOrder = orderSpaceRefs([...orderedOldSpaces, targetRef]);
  let updatedTarget: AtomicSpaceRow | null = null;
  for (const ref of spaceOrder) {
    if (`${ref.kind}:${ref.id}` === targetOrderKey) {
      const data = {
        nombre: next.nombre,
        numero: next.numero,
        pisoId: next.pisoId,
        layoutJson: next.layoutJson as Prisma.InputJsonValue,
        version: { increment: 1 },
      };
      const cas = ref.kind === 'lab'
        ? await tx.laboratorio.updateMany({ where: { tenantId, id: ref.id, version: current.version }, data })
        : await tx.aula.updateMany({ where: { tenantId, id: ref.id, version: current.version }, data });
      if (cas.count !== 1) throw new ApiError(409, 'CONFLICT', 'El espacio fue modificado por otra operacion, reintente');
      updatedTarget = ref.kind === 'lab'
        ? await tx.laboratorio.findUniqueOrThrow({ where: { tenantId_id: { tenantId, id: ref.id } } })
        : await tx.aula.findUniqueOrThrow({ where: { tenantId_id: { tenantId, id: ref.id } } });
      continue;
    }

    const group = oldSpaceRemovals.get(`${ref.kind}:${ref.id}`)!;
    const where = { tenantId_id: { tenantId, id: ref.id } };
    const old = ref.kind === 'lab'
      ? await tx.laboratorio.findUnique({ where, select: { id: true, pisoId: true, version: true, layoutJson: true } })
      : await tx.aula.findUnique({ where, select: { id: true, pisoId: true, version: true, layoutJson: true } });
    if (!old) throw new ApiError(404, 'NOT_FOUND', 'Espacio anterior no encontrado');
    let cleaned: Grid | null = null;
    let working: unknown = old.layoutJson;
    for (const equipmentId of group.equipmentIds.sort((a, b) => a - b)) {
      const nextGrid = stripEquipmentFromLayout(working, equipmentId);
      if (nextGrid) { cleaned = nextGrid; working = nextGrid; }
    }
    // Old spaces are secondary aggregates only when their persisted grid truly
    // changed. FK membership alone is represented by the Equipment event.
    if (!cleaned) continue;
    const cas = ref.kind === 'lab'
      ? await tx.laboratorio.updateMany({ where: { tenantId, id: ref.id, version: old.version }, data: { layoutJson: cleaned as unknown as Prisma.InputJsonValue, version: { increment: 1 } } })
      : await tx.aula.updateMany({ where: { tenantId, id: ref.id, version: old.version }, data: { layoutJson: cleaned as unknown as Prisma.InputJsonValue, version: { increment: 1 } } });
    if (cas.count !== 1) throw new ApiError(409, 'CONFLICT', 'El espacio anterior fue modificado, reintente');
    oldSpaceDrafts.push(spaceLayoutEventDraft(tenantId, ref, {
      id: ref.id, pisoId: old.pisoId, version: old.version + 1, layoutCleaned: true,
    }, { spaceId: ref.id, equipoIds: group.equipmentIds, reason: 'equipment_moved_out', layoutCleaned: true }));
  }
  if (!updatedTarget) throw new Error('El comando de layout no actualizo el espacio objetivo');

  const targetBeforeScopes = spaceScopes(kind, current);
  const targetAfterScopes = spaceScopes(kind, updatedTarget);
  const targetDraft: DomainEventDraft = {
    aggregateType: kind === 'lab' ? AggregateType.LABORATORY : AggregateType.CLASSROOM,
    aggregateId: String(updatedTarget.id),
    aggregateVersion: updatedTarget.version,
    type: kind === 'lab' ? DomainEventType.LaboratoryChanged : DomainEventType.ClassroomChanged,
    changeKinds: ['updated'],
    beforeScopes: targetBeforeScopes,
    afterScopes: targetAfterScopes,
    queryKeys: kind === 'lab'
      ? spaceQueryKeys(tenantId, 'lab', updatedTarget)
      : spaceQueryKeys(tenantId, 'classroom', updatedTarget),
    payload: kind === 'lab'
      ? { laboratorioId: updatedTarget.id, nombre: updatedTarget.nombre, pisoId: updatedTarget.pisoId,
        layoutChanged: true, equipmentIds: [...proposedById.keys()].sort((a, b) => a - b) }
      : { aulaId: updatedTarget.id, nombre: updatedTarget.nombre, pisoId: updatedTarget.pisoId,
        layoutChanged: true, equipmentIds: [...proposedById.keys()].sort((a, b) => a - b) },
  };
  return {
    updated: updatedTarget,
    drafts: [targetDraft, ...equipmentDrafts, ...oldSpaceDrafts],
    affectedEquipmentIds: plans.map(({ after }) => after.id),
  };
}

/**
 * Drops every slot reference to an equipment from a `Laboratorio`/`Aula`
 * `layoutJson` grid. Returns `null` when the grid held no reference, so callers
 * can tell a real layout modification apart from a pure membership change.
 */
export function stripEquipmentFromLayout(layout: unknown, equipoId: number): Grid | null {
  const grid = asGrid(layout);
  if (!grid) return null;
  let changed = false;
  const next = grid.map((row) => row.map((slot) => {
    if (!slot || slot.equipoId !== equipoId) return slot;
    changed = true;
    const { equipoId: _equipoId, equipo: _equipo, ...rest } = slot;
    return rest;
  }));
  return changed ? next : null;
}

/**
 * Drops every cell reference to a laboratory/classroom from a `Piso`
 * `layoutJson` grid, matching the `labId`/`salaId` cell grammar the map UI
 * writes. Returns `null` when the floor held no reference.
 */
export function stripSpaceFromFloorLayout(layout: unknown, kind: 'lab' | 'classroom', spaceId: number): Grid | null {
  const grid = asGrid(layout);
  if (!grid) return null;
  const idFields = kind === 'lab' ? ['labId'] : ['salaId', 'aulaId'];
  const payloadFields = kind === 'lab'
    ? ['labNombre', 'lab']
    : ['salaNombre', 'aulaNombre', 'sala', 'aula'];
  let changed = false;
  const next = grid.map((row) => row.map((cell) => {
    if (!cell || !idFields.some((field) => cell[field] === spaceId)) return cell;
    changed = true;
    const cleaned = { ...cell };
    for (const field of [...idFields, ...payloadFields]) {
      if (field in cleaned) cleaned[field] = null;
    }
    return cleaned;
  }));
  return changed ? next : null;
}

export type SpaceSnapshot = { id: number; pisoId: number | null; version: number; layoutCleaned: boolean };

/**
 * CAS-bumps a space whose membership changed because an equipment entered or
 * left it, and — when the equipment is leaving — clears its slot from the
 * space's own `layoutJson` in the same transaction, so the persisted occupancy
 * can never keep pointing at an equipment that moved away or was deleted.
 *
 * Callers must only reach this when the membership actually changed; a
 * description/owner/status-only update leaves every space untouched.
 */
export async function applySpaceMembershipChange(
  tx: Prisma.TransactionClient,
  tenantId: string,
  ref: SpaceRef,
  options: { removeEquipmentId?: number } = {},
): Promise<SpaceSnapshot> {
  const where = { tenantId_id: { tenantId, id: ref.id } };
  const select = { id: true, pisoId: true, version: true, layoutJson: true } as const;
  const current = ref.kind === 'lab'
    ? await tx.laboratorio.findUnique({ where, select })
    : await tx.aula.findUnique({ where, select });
  if (!current) throw new ApiError(404, 'NOT_FOUND', 'Ubicacion no encontrada');

  const cleaned = options.removeEquipmentId === undefined
    ? null
    : stripEquipmentFromLayout(current.layoutJson, options.removeEquipmentId);
  const data = {
    version: { increment: 1 },
    ...(cleaned ? { layoutJson: cleaned as unknown as Prisma.InputJsonValue } : {}),
  };
  const cas = ref.kind === 'lab'
    ? await tx.laboratorio.updateMany({ where: { tenantId, id: ref.id, version: current.version }, data })
    : await tx.aula.updateMany({ where: { tenantId, id: ref.id, version: current.version }, data });
  if (cas.count !== 1) throw new ApiError(409, 'CONFLICT', 'La ubicacion fue modificada por otra operacion, reintente');

  return { id: current.id, pisoId: current.pisoId, version: current.version + 1, layoutCleaned: cleaned !== null };
}

export function spaceLayoutEventDraft(
  tenantId: string,
  ref: SpaceRef,
  snapshot: SpaceSnapshot,
  payload: unknown,
): DomainEventDraft {
  const scopeSet = spaceScopes(ref.kind, snapshot);
  return {
    aggregateType: ref.kind === 'lab' ? AggregateType.LABORATORY : AggregateType.CLASSROOM,
    aggregateId: String(ref.id),
    aggregateVersion: snapshot.version,
    type: ref.kind === 'lab' ? DomainEventType.LaboratoryChanged : DomainEventType.ClassroomChanged,
    changeKinds: ['updated'],
    beforeScopes: scopeSet,
    afterScopes: scopeSet,
    queryKeys: spaceQueryKeys(tenantId, ref.kind, snapshot),
    payload,
  };
}

/**
 * Clears a deleted laboratory/classroom out of its floor's map grid inside the
 * same transaction as the delete, and CAS-bumps the floor only when a reference
 * was actually removed — a floor whose grid never mentioned the space is not an
 * aggregate that changed, so it emits nothing.
 */
export async function cleanFloorLayoutReference(
  tx: Prisma.TransactionClient,
  tenantId: string,
  floorId: number,
  kind: 'lab' | 'classroom',
  spaceId: number,
): Promise<DomainEventDraft | null> {
  const current = await tx.piso.findUnique({
    where: { tenantId_id: { tenantId, id: floorId } },
    select: { id: true, version: true, layoutJson: true },
  });
  if (!current) return null;
  const cleaned = stripSpaceFromFloorLayout(current.layoutJson, kind, spaceId);
  if (!cleaned) return null;

  const cas = await tx.piso.updateMany({
    where: { tenantId, id: floorId, version: current.version },
    data: { layoutJson: cleaned as unknown as Prisma.InputJsonValue, version: { increment: 1 } },
  });
  if (cas.count !== 1) throw new ApiError(409, 'CONFLICT', 'El piso fue modificado por otra operacion, reintente');

  const scopeSet = floorScopes(floorId);
  return {
    aggregateType: AggregateType.FLOOR,
    aggregateId: String(floorId),
    aggregateVersion: current.version + 1,
    type: DomainEventType.FloorChanged,
    changeKinds: ['updated'],
    beforeScopes: scopeSet,
    afterScopes: scopeSet,
    queryKeys: floorQueryKeys(tenantId, floorId),
    payload: { pisoId: floorId, removed: { kind, spaceId }, reason: 'space_deleted' },
  };
}
