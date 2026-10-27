/**
 * Coordina el refetch del detalle de un ticket, fuera de React, para poder
 * probar con `node:test` puro (sin jsdom) la condición de carrera que
 * encontró la revisión fría de tablero-modal-ticket: el modal del tablero
 * reabre un ticket distinto sin desmontarse, y una respuesta que llega
 * tarde para el ticket anterior no puede pisar ni reencadenar un refetch
 * sobre el que se está mostrando ahora (ver `refetch-coordinador.test.ts`).
 *
 * `activar(id)` fija cuál es el ticket "vigente"; cambiarlo abandona
 * cualquier refetch en cola del anterior (ya no tiene sentido reencadenar un
 * refetch "completo" pendiente si el usuario ya está mirando otro ticket).
 * `esVigente(id)` lo consulta `useTicketDetalle` antes de aplicar cualquier
 * respuesta (`setTicket`, `setComentarios`, el cambio optimista de
 * prioridad): si ya no es vigente, se descarta en vez de aplicarse.
 * `ejecutarRefetch(id, tipo, ejecutar)` mantiene como mucho un refetch en
 * vuelo a la vez para el ticket vigente — si llega otro mientras uno corre,
 * se anota como pendiente (`completo` siempre gana sobre `comentarios`) y
 * se ejecuta recién al terminar el actual — pero nunca reencadena sobre un
 * `id` que dejó de ser vigente.
 */

export type TipoRefetch = "completo" | "comentarios";

export interface CoordinadorDeTicket {
  activar(id: number | null): void;
  esVigente(id: number): boolean;
  ejecutarRefetch(
    id: number,
    tipo: TipoRefetch,
    ejecutar: (tipo: TipoRefetch) => Promise<void>,
  ): Promise<void>;
}

export function crearCoordinadorDeTicket(): CoordinadorDeTicket {
  let actual: number | null = null;
  let enVuelo = false;
  let pendiente: TipoRefetch | null = null;

  function activar(id: number | null): void {
    if (id === actual) return;
    actual = id;
    // El refetch en vuelo (si lo hay) sigue corriendo -- no se puede
    // cancelar una promesa ya lanzada -- pero su respuesta quedará
    // descartada por `esVigente` cuando llegue, y la cola pendiente del
    // ticket anterior no significa nada para el nuevo: arranca limpia.
    enVuelo = false;
    pendiente = null;
  }

  function esVigente(id: number): boolean {
    return actual === id;
  }

  async function ejecutarRefetch(
    id: number,
    tipo: TipoRefetch,
    ejecutar: (tipo: TipoRefetch) => Promise<void>,
  ): Promise<void> {
    if (!esVigente(id)) return;
    if (enVuelo) {
      pendiente = pendiente === "completo" || tipo === "completo" ? "completo" : "comentarios";
      return;
    }
    enVuelo = true;
    try {
      await ejecutar(tipo);
    } finally {
      // Si cambió el ticket activo mientras `ejecutar` corría, `activar` ya
      // puso `enVuelo`/`pendiente` en su estado limpio para el ticket nuevo:
      // tocarlos acá los pisaría con el cierre de una llamada que ya no es
      // la vigente.
      if (esVigente(id)) {
        enVuelo = false;
        const siguiente = pendiente;
        if (siguiente) {
          pendiente = null;
          void ejecutarRefetch(id, siguiente, ejecutar);
        }
      }
    }
  }

  return { activar, esVigente, ejecutarRefetch };
}
