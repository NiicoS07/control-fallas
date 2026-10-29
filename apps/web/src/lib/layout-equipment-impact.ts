// Logica pura (sin React, sin red) para que el editor de layout de un
// laboratorio sepa, antes de guardar, que equipos va a desasignar. El grid
// del editor conserva el equipoId de cada slot mientras no se lo toque; un
// resize, un preset o "Limpiar Todo" regeneran slots nuevos sin equipoId, y
// cambiar la herramienta de un slot puede dejarlo con un tipo incompatible
// con el equipo que tenia (p.ej. convertir un slot DOCENTE en PASILLO sin
// soltar su equipoId). `calcularImpactoLayout` decide, slot por slot, que
// equipoId sigue siendo valido para el grid que se va a guardar y cual se
// cae, para poder pedir confirmacion antes de guardar. El servidor
// (`applyAuthoritativeEquipmentLayout`) sigue siendo quien reconcilia de
// verdad contra esa misma grilla; esto solo preve el resultado para el modal.

export type SlotType = "ESTUDIANTE" | "DOCENTE" | "PROYECTOR" | "PASILLO" | "BLOQUEADO" | "VACIO";

export interface EquipoResumenLayout {
  id: number;
  codigoQR?: string | null;
  tipoNombre: string;
  rol?: "ESTUDIANTE" | "DOCENTE" | null;
  credencialDocenteId?: string | null;
  credencialUsername?: string | null;
}

export interface SlotLayout {
  id: string;
  x: number;
  y: number;
  type: SlotType;
  label?: string;
  equipoId?: number;
  equipo?: unknown;
}

const SLOTS_SIN_EQUIPO: ReadonlySet<SlotType> = new Set(["PASILLO", "BLOQUEADO", "VACIO"]);

function slotAdmiteEquipo(tipo: SlotType, equipo: EquipoResumenLayout): boolean {
  if (SLOTS_SIN_EQUIPO.has(tipo)) return false;
  if (tipo === "PROYECTOR") return equipo.tipoNombre.toLowerCase().includes("proyector");
  if (tipo === "DOCENTE") return equipo.rol === "DOCENTE";
  if (tipo === "ESTUDIANTE") return equipo.rol !== "DOCENTE";
  return false;
}

export interface ImpactoLayout {
  equiposDesasignados: EquipoResumenLayout[];
  gridParaGuardar: SlotLayout[][];
}

export function calcularImpactoLayout(
  grid: SlotLayout[][],
  equiposAsignados: Map<number, EquipoResumenLayout>,
): ImpactoLayout {
  const conservados = new Set<number>();
  const gridParaGuardar = grid.map((fila) =>
    fila.map((slot) => {
      const { equipo, ...sinEquipoAnidado } = slot;
      if (slot.equipoId == null) return sinEquipoAnidado;
      const equipoInfo = equiposAsignados.get(slot.equipoId);
      if (equipoInfo && slotAdmiteEquipo(slot.type, equipoInfo)) {
        conservados.add(slot.equipoId);
        return sinEquipoAnidado;
      }
      const { equipoId, ...sinEquipo } = sinEquipoAnidado;
      return sinEquipo;
    }),
  );
  const equiposDesasignados = [...equiposAsignados.values()]
    .filter((equipo) => !conservados.has(equipo.id))
    .sort((a, b) => a.id - b.id);
  return { equiposDesasignados, gridParaGuardar };
}

/** Lee el mapa equipoId -> resumen desde un layoutJson ya hidratado por el GET del laboratorio. */
export function extraerEquiposDeLayout(layout: unknown): Map<number, EquipoResumenLayout> {
  const resultado = new Map<number, EquipoResumenLayout>();
  if (!Array.isArray(layout)) return resultado;
  for (const fila of layout) {
    if (!Array.isArray(fila)) continue;
    for (const slot of fila) {
      if (!slot || typeof slot !== "object") continue;
      const equipoId = (slot as Record<string, unknown>).equipoId;
      const equipo = (slot as Record<string, unknown>).equipo as Record<string, any> | undefined;
      if (equipoId == null || !equipo || typeof equipo !== "object") continue;
      const id = Number(equipoId);
      resultado.set(id, {
        id,
        codigoQR: equipo.codigoQR ?? null,
        tipoNombre: equipo.tipo?.nombre ?? "",
        rol: equipo.rol ?? null,
        credencialDocenteId: equipo.credencialDocenteId ?? null,
        credencialUsername: equipo.credencialDocente?.username ?? null,
      });
    }
  }
  return resultado;
}
