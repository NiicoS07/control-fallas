/**
 * Tablero de reportes (RF041): columnas, orden y mapa de transiciones.
 *
 * Todo lo que hay acá es lógica pura, sin React ni Prisma, por dos razones: la
 * usan a la vez la ruta del tablero (servidor) y el componente que arrastra
 * (cliente), y es la parte que conviene tener cubierta por tests sin base de
 * datos.
 *
 * El mapa de transiciones **no inventa reglas**: cada movimiento permitido
 * corresponde a un comando que ya existe en `api/tickets/[id]/*`, con las
 * mismas precondiciones que ese comando revalida en la transacción. Acá se
 * replican para no ofrecer un arrastre que la API va a rechazar; la
 * autorización real sigue siendo la de la API. Cuando un movimiento no se
 * puede, el motivo explica *por dónde sí* se hace, porque un tablero que solo
 * dice "no" no enseña el flujo.
 *
 * Que un comando exista no alcanza para que sea un arrastre. Una transición
 * cuyo centro es elegir sobre qué equipos se aplica no cabe en soltar una
 * tarjeta sobre una columna: `reabrir` existe y funciona, pero reabrir "todo el
 * ticket" no es la operación que alguien quiere, así que vive solo en el
 * detalle.
 */

export const ESTADOS_TABLERO = [
  'PENDIENTE',
  'EN_REVISION',
  'REPARADO',
  'CERRADO',
  'CANCELADO',
] as const;

export type EstadoTablero = (typeof ESTADOS_TABLERO)[number];

/**
 * Estados de los que no sale ningún arrastre: sus tarjetas se ven pero no se
 * mueven. Un cerrado todavía se puede reabrir, pero eso se hace en el detalle.
 */
export const ESTADOS_TERMINALES: readonly EstadoTablero[] = ['CERRADO', 'CANCELADO'];

export const ESTADO_LABEL: Record<EstadoTablero, string> = {
  PENDIENTE: 'Pendiente',
  EN_REVISION: 'En revisión',
  REPARADO: 'Reparado',
  CERRADO: 'Cerrado',
  CANCELADO: 'Cancelado',
};

export type TipoTablero = 'FALLA' | 'MANTENCION';
export type PrioridadTablero = 'BAJA' | 'MEDIA' | 'ALTA';

/** Roles de la web. El docente (credencial de escritorio) no entra al tablero. */
export type RolTablero = 'ADMIN' | 'SOPORTE_TECNICO';

/** Una tarjeta del tablero: lo justo para dibujarla y decidir un arrastre. */
export type TarjetaTablero = {
  id: number;
  titulo: string;
  estado: EstadoTablero;
  tipo: TipoTablero;
  prioridad: PrioridadTablero;
  /** Nombre legible del laboratorio o aula, ya armado por la API. */
  ubicacion: string;
  /** Clave del espacio (`lab:12` / `aula:3`), la misma que usa el filtro. */
  espacio: string | null;
  asignadoA: string | null;
  asignadoANombre: string | null;
  cantidadEquipos: number;
  /** ISO. */
  fechaReporte: string;
  /** ISO, solo en cerrados y cancelados. */
  fechaCierre: string | null;
  /**
   * `true` si este usuario puede abrir el detalle (`GET /api/tickets/[id]`
   * responde 200 con el mismo usuario). Lo calcula el servidor con la misma
   * regla de `authorize()` que usa el detalle, para que nunca puedan
   * divergir. Una tarjeta con `false` no ofrece enlace ni arrastre: queda
   * marcada "asignado a X" para no perder la visión general.
   */
  puedeAbrir: boolean;
};

/* ------------------------------ Orden ------------------------------ */

const RANGO_PRIORIDAD: Record<PrioridadTablero, number> = { ALTA: 0, MEDIA: 1, BAJA: 2 };

/**
 * Orden de una columna abierta: prioridad alta primero y, a igual prioridad, el
 * más antiguo arriba (es el que lleva más tiempo esperando). El `id` desempata
 * para que el orden sea total y el tablero no baile entre recargas.
 */
export function compararAbiertas(a: TarjetaTablero, b: TarjetaTablero): number {
  const porPrioridad = RANGO_PRIORIDAD[a.prioridad] - RANGO_PRIORIDAD[b.prioridad];
  if (porPrioridad !== 0) return porPrioridad;
  const porFecha = Date.parse(a.fechaReporte) - Date.parse(b.fechaReporte);
  if (porFecha !== 0) return porFecha;
  return a.id - b.id;
}

/**
 * Orden de las columnas terminales: lo último que se cerró o canceló arriba. En
 * un ticket ya cerrado la prioridad no dice nada, y estas columnas se muestran
 * recortadas a las últimas N, así que lo útil es tener lo reciente a la vista.
 */
export function compararTerminales(a: TarjetaTablero, b: TarjetaTablero): number {
  const fechaA = Date.parse(a.fechaCierre ?? a.fechaReporte);
  const fechaB = Date.parse(b.fechaCierre ?? b.fechaReporte);
  if (fechaA !== fechaB) return fechaB - fechaA;
  return b.id - a.id;
}

export function ordenarColumna(estado: EstadoTablero, tarjetas: TarjetaTablero[]): TarjetaTablero[] {
  const comparador = ESTADOS_TERMINALES.includes(estado) ? compararTerminales : compararAbiertas;
  return [...tarjetas].sort(comparador);
}

/* --------------------------- Transiciones --------------------------- */

/** Dato que hay que pedir en un modal antes de llamar al comando. */
export type DatoPedido = 'motivoCancelacion' | 'comentarioCierre';

export type ComandoTransicion = {
  /** Nombre del comando, igual que su carpeta en `api/tickets/[id]/`. */
  comando: 'asignar' | 'liberar' | 'close' | 'cancelar';
  metodo: 'PATCH' | 'POST';
  /** Lo que el usuario cree que está haciendo, para el modal y los avisos. */
  etiqueta: string;
  pide?: DatoPedido;
};

export type Transicion =
  | { permitida: true; comando: ComandoTransicion }
  | { permitida: false; motivo: string };

type Clave = `${EstadoTablero}->${EstadoTablero}`;

type Movimiento = {
  comando: ComandoTransicion;
  /**
   * Replica las precondiciones del comando (rol y estado del ticket). Devuelve
   * el motivo del rechazo, o `null` si el movimiento se puede intentar.
   */
  revisar: (ticket: TicketParaTransicion, rol: RolTablero, usuarioId: string) => string | null;
};

export type TicketParaTransicion = Pick<TarjetaTablero, 'estado' | 'asignadoA' | 'asignadoANombre'>;

const esSuyo = (ticket: TicketParaTransicion, usuarioId: string) => ticket.asignadoA === usuarioId;

const quienLoTiene = (ticket: TicketParaTransicion) =>
  ticket.asignadoANombre ? `${ticket.asignadoANombre}` : 'otra persona';

/**
 * Pide lo mismo que `authorize()` para TICKET_RELEASE / TICKET_CLOSE /
 * TICKET_REOPEN: admin siempre, soporte solo sobre el ticket que tiene tomado.
 */
function adminOSoporteAsignado(
  ticket: TicketParaTransicion,
  rol: RolTablero,
  usuarioId: string,
  accion: string,
): string | null {
  if (rol === 'ADMIN') return null;
  if (esSuyo(ticket, usuarioId)) return null;
  return ticket.asignadoA
    ? `${accion} solo puede hacerlo un admin o ${quienLoTiene(ticket)}, que es quien tiene el ticket.`
    : `${accion} necesita tener el ticket tomado: tómalo primero o pídele a un admin que lo haga.`;
}

/**
 * Los movimientos que el tablero sabe hacer. Lo que no está acá no se puede
 * arrastrar, y `MOTIVOS` de más abajo explica por qué.
 */
const MOVIMIENTOS: Partial<Record<Clave, Movimiento>> = {
  // `PATCH asignar`: toma el ticket y lo deja EN_REVISION de una vez.
  'PENDIENTE->EN_REVISION': {
    comando: { comando: 'asignar', metodo: 'PATCH', etiqueta: 'Tomar el ticket' },
    revisar: (ticket, rol, usuarioId) => {
      // La ruta exige el rol soporte explícitamente, no SUPPORT_OR_ADMIN: no
      // existe un comando para que un admin asigne a otra persona.
      if (rol !== 'SOPORTE_TECNICO') {
        return 'Solo soporte técnico puede tomar un ticket, y un admin no puede asignárselo a otra persona.';
      }
      if (!ticket.asignadoA) return null;
      // Un ticket reabierto vuelve a PENDIENTE conservando su asignado. Ahí
      // `asignar` no mueve el estado (responde "ya estaba asignado"), así que
      // no se ofrece el arrastre: el camino es iniciar la reparación.
      return esSuyo(ticket, usuarioId)
        ? 'Este ticket ya está tomado por ti y volvió a Pendiente al reabrirse: inicia la reparación de un equipo en el detalle para pasarlo a En revisión.'
        : `El ticket ya lo tomó ${quienLoTiene(ticket)}.`;
    },
  },

  // `PATCH liberar`: suelta la asignación y lo devuelve a PENDIENTE.
  'EN_REVISION->PENDIENTE': {
    comando: { comando: 'liberar', metodo: 'PATCH', etiqueta: 'Liberar el ticket' },
    revisar: (ticket, rol, usuarioId) => {
      // `liberar` responde 409 si no hay nada que soltar. Un ticket puede
      // llegar a EN_REVISION sin asignado, porque iniciar la reparación de un
      // equipo mueve el estado sin tomar el ticket.
      if (!ticket.asignadoA) return 'El ticket no está tomado por nadie, así que no hay nada que liberar.';
      return adminOSoporteAsignado(ticket, rol, usuarioId, 'Liberar un ticket');
    },
  },

  // `POST close`: cierra y devuelve los equipos a OK.
  'REPARADO->CERRADO': {
    comando: {
      comando: 'close',
      metodo: 'POST',
      etiqueta: 'Cerrar el ticket',
      pide: 'comentarioCierre',
    },
    // Un ticket en REPARADO tiene todos sus items reparados (es justamente lo
    // que lo mueve a ese estado), así que no hace falta revisar los items acá;
    // `close` los revalida igual antes de escribir.
    revisar: (ticket, rol, usuarioId) => adminOSoporteAsignado(ticket, rol, usuarioId, 'Cerrar un ticket'),
  },

  // `PATCH cancelar`: descarta un reporte que nadie tomó.
  'PENDIENTE->CANCELADO': {
    comando: {
      comando: 'cancelar',
      metodo: 'PATCH',
      etiqueta: 'Cancelar el ticket',
      pide: 'motivoCancelacion',
    },
    revisar: (ticket, rol) => {
      // TICKET_CANCEL es de admin, o del docente que reportó (y el docente no
      // usa el tablero).
      if (rol !== 'ADMIN') return 'Cancelar un ticket es cosa de un admin.';
      if (ticket.asignadoA) {
        return `No se puede cancelar un ticket ya tomado: ${quienLoTiene(ticket)} tiene que liberarlo primero.`;
      }
      return null;
    },
  },

  // Reabrir no se arrastra: `reabrir` elige qué equipos volvieron a fallar, y
  // esa elección es el centro de la operación, no un dato de relleno. Vive en
  // el detalle del ticket; ver `MOTIVOS_DESDE.CERRADO`.
};

/**
 * Por qué no se puede un movimiento que no está en `MOVIMIENTOS`. Se busca
 * primero el par exacto, después cualquier salida de ese estado y por último
 * cualquier llegada a ese estado.
 */
const MOTIVOS_PAR: Partial<Record<Clave, string>> = {
  'REPARADO->PENDIENTE': 'Desde Reparado lo único que queda es cerrar el ticket.',
  'REPARADO->EN_REVISION':
    'Desde Reparado lo único que queda es cerrar el ticket. Para volver a revisar un equipo hay que cerrarlo y reabrirlo desde el detalle.',
};

const MOTIVOS_DESDE: Partial<Record<EstadoTablero, string>> = {
  // Un cerrado no sale del tablero por ninguna columna: reabrirlo exige elegir
  // qué equipos volvieron a fallar, y eso se hace en el detalle del ticket.
  CERRADO:
    'Un ticket cerrado se reabre desde su detalle, eligiendo qué equipos volvieron a fallar; desde el tablero no se puede.',
  CANCELADO: 'Un ticket cancelado es definitivo: no se reactiva, se reporta de nuevo.',
};

const MOTIVOS_HACIA: Partial<Record<EstadoTablero, string>> = {
  REPARADO:
    'Un ticket pasa a Reparado cuando sus equipos quedan reparados uno por uno, con su nota de técnico: eso se hace en el detalle del ticket.',
  CERRADO: 'Un ticket se cierra desde Reparado, con todos sus equipos reparados.',
  CANCELADO: 'Solo se puede cancelar un reporte que está Pendiente y que nadie tomó.',
  EN_REVISION: 'Para pasar un ticket a En revisión hay que tomarlo estando Pendiente.',
  PENDIENTE: 'No hay forma de devolver este ticket a Pendiente desde ese estado.',
};

/**
 * ¿Se puede soltar la tarjeta en esa columna? Devuelve el comando a ejecutar, o
 * el motivo del rechazo para avisar y dejar la tarjeta donde estaba.
 */
export function evaluarTransicion({
  desde,
  hacia,
  ticket,
  rol,
  usuarioId,
}: {
  desde: EstadoTablero;
  hacia: EstadoTablero;
  ticket: TicketParaTransicion;
  rol: RolTablero;
  usuarioId: string;
}): Transicion {
  if (desde === hacia) {
    // Soltar en la misma columna no es un error: el orden lo fija la prioridad,
    // así que simplemente no hay nada que hacer.
    return { permitida: false, motivo: 'La tarjeta ya está en esa columna.' };
  }

  const clave: Clave = `${desde}->${hacia}`;
  const movimiento = MOVIMIENTOS[clave];
  if (!movimiento) {
    const motivo =
      MOTIVOS_PAR[clave] ??
      MOTIVOS_DESDE[desde] ??
      MOTIVOS_HACIA[hacia] ??
      `No hay un comando para pasar de ${ESTADO_LABEL[desde]} a ${ESTADO_LABEL[hacia]}.`;
    return { permitida: false, motivo };
  }

  const rechazo = movimiento.revisar(ticket, rol, usuarioId);
  if (rechazo) return { permitida: false, motivo: rechazo };
  return { permitida: true, comando: movimiento.comando };
}

/** Las columnas donde esta tarjeta se puede soltar, para marcarlas al arrastrar. */
export function columnasDestino(args: {
  ticket: TicketParaTransicion;
  rol: RolTablero;
  usuarioId: string;
}): EstadoTablero[] {
  return ESTADOS_TABLERO.filter((hacia) => {
    if (hacia === args.ticket.estado) return false;
    return evaluarTransicion({ desde: args.ticket.estado, hacia, ...args }).permitida;
  });
}
