import { esTicketAbierto } from "@/lib/tickets/estados";
/**
 * Reglas de la ejecución de una SOLICITUD en la web: qué botón ofrecer por
 * equipo, cuándo exige el `detalle`, quién puede ejecutar, cerrar o
 * reabrirla, y qué bloquea el cierre.
 *
 * Es un espejo a propósito de `apps/web/src/lib/api/solicitud-command.ts`
 * (el servidor), no una fuente nueva de verdad: el servidor sigue siendo
 * quien decide y responde 403/409/400 si algo no calza. Esto solo evita que
 * la pantalla ofrezca un botón que va a fallar, igual que ya hace
 * `CambiarPrioridad` ocultando su control en vez de validar.
 *
 * Suelto de React y de Prisma para poder probarlo sin jsdom (el repo evita
 * jsdom a propósito): los componentes (`SolicitudEquipos.tsx`,
 * `SolicitudCerrar.tsx`) importan de acá y quedan finos.
 */

export type ResultadoSolicitud = "PENDIENTE" | "APLICADO" | "CON_FALLA" | "OMITIDO";

export const RESULTADO_LABEL: Record<ResultadoSolicitud, string> = {
  PENDIENTE: "Pendiente",
  APLICADO: "Aplicado",
  CON_FALLA: "Con falla",
  OMITIDO: "Omitido",
};

export function esResultadoSolicitud(value: unknown): value is ResultadoSolicitud {
  return value === "PENDIENTE" || value === "APLICADO" || value === "CON_FALLA" || value === "OMITIDO";
}

/** Espejo de `RESULTADOS_QUE_EXIGEN_DETALLE` del servidor. */
export function exigeDetalle(resultado: ResultadoSolicitud): boolean {
  return resultado === "CON_FALLA" || resultado === "OMITIDO";
}

type UsuarioSesion = { id?: string | null; rol?: string | null } | null | undefined;
type TicketConAsignado = { asignadoA?: string | null; mantencionesDerivadas?: { id: number }[] };

/**
 * Espejo de `authorize(..., 'SOLICITUD_EXECUTE', ...)`: solo el soporte
 * asignado, nunca el admin ni quien la pidió.
 */
export function puedeEjecutarSolicitud(usuario: UsuarioSesion, ticket: TicketConAsignado): boolean {
  return !ticket.mantencionesDerivadas?.length && !!usuario?.id && usuario.rol === "SOPORTE_TECNICO" && ticket.asignadoA === usuario.id;
}

/** Espejo de `authorize(..., 'TICKET_CLOSE', ...)`: admin o soporte asignado. */
export function puedeCerrarSolicitud(usuario: UsuarioSesion, ticket: TicketConAsignado): boolean {
  if (!usuario?.id || ticket.mantencionesDerivadas?.length) return false;
  if (usuario.rol === "ADMIN") return true;
  return usuario.rol === "SOPORTE_TECNICO" && ticket.asignadoA === usuario.id;
}

/**
 * Espejo de `authorize(..., 'SOLICITUD_REOPEN', ...)`: admin o soporte
 * asignado, nunca la credencial que la pidió (reabrir resetea a PENDIENTE el
 * resultado de cada equipo seleccionado). Mismo predicado que
 * `puedeCerrarSolicitud` -- se declara aparte porque son acciones distintas
 * del servidor y conviene poder leer/probar cada una por su nombre.
 */
export function puedeReabrirSolicitud(usuario: UsuarioSesion, ticket: TicketConAsignado): boolean {
  if (!usuario?.id || ticket.mantencionesDerivadas?.length) return false;
  if (usuario.rol === "ADMIN") return true;
  return usuario.rol === "SOPORTE_TECNICO" && ticket.asignadoA === usuario.id;
}

/**
 * Si corresponde ofrecer el botón "Reabrir solicitud": solo en una
 * SOLICITUD (una FALLA se reabre distinto -- la credencial que la reportó
 * puede pedirlo, y esa UI no es la de esta pantalla) y solo cuando está
 * CERRADA (`POST .../reabrir` responde 409 desde cualquier otro estado).
 */
export function muestraBotonReabrir(
  ticket: { tipo?: string | null; estado: string } & TicketConAsignado,
  usuario: UsuarioSesion,
): boolean {
  if (ticket.tipo !== "SOLICITUD") return false;
  if (ticket.estado !== "CERRADO") return false;
  return puedeReabrirSolicitud(usuario, ticket);
}

type ItemConResultado = { id: number; equipoId: number; resultado: ResultadoSolicitud | null };

/** Espejo de `evaluarCierreSolicitud` del servidor. */
export function evaluarCierreSolicitud(items: ItemConResultado[]): {
  bloqueados: ItemConResultado[];
  omitidos: ItemConResultado[];
} {
  return {
    bloqueados: items.filter((item) => item.resultado === null || item.resultado === "PENDIENTE" || item.resultado === "CON_FALLA"),
    omitidos: items.filter((item) => item.resultado === "OMITIDO"),
  };
}

/** El cierre exige comentario en cuanto hay al menos un equipo omitido. */
export function requiereComentarioAlCerrar(items: ItemConResultado[]): boolean {
  return evaluarCierreSolicitud(items).omitidos.length > 0;
}

/**
 * Espejo de la rama `if (ticket.laboratorioId)` de `close/route.ts`: una
 * solicitud de aula nunca exige categoría (excepción conocida, documentada
 * en el ticket del servidor); una de laboratorio la exige salvo que ya
 * traiga una desde que se creó.
 */
export function necesitaCategoriaAlCerrar(ticket: {
  laboratorioId: number | null;
  categoriaMantencionId?: number | null;
}): boolean {
  return ticket.laboratorioId !== null && !ticket.categoriaMantencionId;
}

export type AccionItemSolicitud =
  | { tipo: "resultado"; resultado: ResultadoSolicitud; etiqueta: string }
  | { tipo: "abrirFalla"; etiqueta: string };

/**
 * Qué botones ofrecer para un equipo, según su resultado actual.
 *
 * Una falla enlazada todavía abierta bloquea CUALQUIER cambio de resultado
 * de ese equipo, sea cual sea el resultado actual -- no solo cuando está
 * CON_FALLA. El caso que lo exige: la solicitud se cierra con el equipo ya
 * resuelto (Aplicado u Omitido, no se puede cerrar con CON_FALLA); alguien
 * reabre luego la falla enlazada (la credencial que reportó puede) y, por
 * separado, admin/soporte reabre la solicitud -- eso repone el equipo a
 * PENDIENTE sin tocar la falla, que sigue abierta. `resultado/route.ts`
 * rechaza con 409 cualquier resultado que no sea CON_FALLA mientras la falla
 * enlazada esté abierta (dejaría el motivo huérfano), así que la pantalla no
 * puede ofrecer un botón que va a fallar en PENDIENTE tampoco. Lo que corresponde ahí es el enlace a esa
 * falla (lo resuelve el componente con `fallaAbiertaDe`), nunca un botón.
 */
export function accionesDisponibles(
  resultado: ResultadoSolicitud | null,
  tieneFallaAbierta: boolean,
): AccionItemSolicitud[] {
  if (tieneFallaAbierta) return [];
  if (resultado === "CON_FALLA") {
    return [
      { tipo: "resultado", resultado: "PENDIENTE", etiqueta: "Reintentar" },
      { tipo: "abrirFalla", etiqueta: "Abrir falla enlazada" },
      { tipo: "resultado", resultado: "OMITIDO", etiqueta: "Omitir" },
    ];
  }
  if (resultado === "APLICADO" || resultado === "OMITIDO") return [];
  // null (no debería existir en una solicitud) y PENDIENTE: a marcar.
  return [
    { tipo: "resultado", resultado: "APLICADO", etiqueta: "Aplicado" },
    { tipo: "resultado", resultado: "CON_FALLA", etiqueta: "Con falla" },
    { tipo: "resultado", resultado: "OMITIDO", etiqueta: "Omitido" },
  ];
}

type FallaDerivada = { id: number; estado: string };

/** La única falla enlazada todavía abierta de un equipo, si tiene una. */
export function fallaAbiertaDe(fallasDerivadas: FallaDerivada[] | undefined): FallaDerivada | null {
  return fallasDerivadas?.find((falla) => esTicketAbierto(falla.estado)) ?? null;
}

export const TEXTO_CERRADO_CON_EXCEPCIONES = "Cerrada con excepciones: hubo equipos omitidos.";

/**
 * Si corresponde mostrar el aviso de "cerrada con excepciones": solo tiene
 * sentido con la solicitud ya CERRADA y `cerradoConExcepciones` en `true`
 * (lo pone el cierre cuando quedó algún equipo OMITIDO). Sin color de
 * problema a propósito -- el color se reserva para el estado, y esto es una
 * aclaración del cierre, no una falla.
 */
export function muestraAvisoExcepciones(ticket: { estado: string; cerradoConExcepciones?: boolean | null }): boolean {
  return ticket.estado === "CERRADO" && !!ticket.cerradoConExcepciones;
}
