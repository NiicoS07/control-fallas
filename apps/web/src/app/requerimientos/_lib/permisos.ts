/**
 * Quién puede qué en la pantalla de requerimientos semestrales.
 *
 * Puro a propósito (nada de `next-auth` ni de componentes) para que se pueda
 * probar sin montar React. El servidor (`authorize()`, acciones
 * `REQUIREMENT_READ`, `REQUIREMENT_RESPONSE_EDIT`, `REQUIREMENT_CAMPAIGN_MANAGE`)
 * es la autoridad real; esto es solo lo que la pantalla ofrece, para no mostrar
 * un botón que el servidor va a rechazar con 403.
 *
 * El rol de sesión llega como `string | undefined` porque `next-auth` no lo
 * tipa en `Session["user"]` (se agrega en los callbacks de `lib/auth/config.ts`).
 * Cualquier valor que no sea `ADMIN` o `SOPORTE_TECNICO` —incluido
 * `undefined`— no ve nada: el docente no tiene una sesión web con ese rol, así
 * que esta función ya lo excluye sin tener que nombrarlo.
 */

export type EstadoCampana = 'BORRADOR' | 'ABIERTA' | 'CERRADA';

/** La entrada del menú y las pantallas del módulo: admin y soporte. */
export function puedeVerRequerimientos(rol: string | null | undefined): boolean {
  return rol === 'ADMIN' || rol === 'SOPORTE_TECNICO';
}

/** Crear, editar el borrador, abrir y cerrar campañas: solo admin. */
export function puedeGestionarCampanas(rol: string | null | undefined): boolean {
  return rol === 'ADMIN';
}

/** Cargar o editar la respuesta de un espacio: admin y soporte. */
export function puedeCargarRespuestas(rol: string | null | undefined): boolean {
  return puedeVerRequerimientos(rol);
}

/**
 * Si el rol y el estado de la campaña dejan editar la respuesta de un
 * espacio. El servidor solo acepta el PUT con la campaña `ABIERTA`
 * (`assertCampanaAbierta`); fuera de eso la respuesta es de solo lectura,
 * para cualquier rol.
 */
export function puedeEditarRespuesta(rol: string | null | undefined, estado: EstadoCampana): boolean {
  return puedeCargarRespuestas(rol) && estado === 'ABIERTA';
}

export type AccionesCampana = {
  puedeEditar: boolean;
  puedeAbrir: boolean;
  puedeCerrar: boolean;
};

/**
 * Qué botones ofrecer en una fila de campaña, según el rol y su estado. Única
 * fuente de esta regla: la usan la lista y el detalle, así que no pueden
 * divergir.
 *
 * - `BORRADOR`: se puede editar (periodo/fechas) y abrir. No hay cerrar
 *   todavía — el servidor lo rechaza con `REQUIREMENT_CAMPAIGN_STATE_CONFLICT`.
 * - `ABIERTA`: ya no se edita (las respuestas cuelgan de esas fechas); se
 *   puede cerrar.
 * - `CERRADA`: es definitiva, de solo lectura. No hay "reabrir".
 */
export function accionesCampana(rol: string | null | undefined, estado: EstadoCampana): AccionesCampana {
  if (!puedeGestionarCampanas(rol)) return { puedeEditar: false, puedeAbrir: false, puedeCerrar: false };
  return {
    puedeEditar: estado === 'BORRADOR',
    puedeAbrir: estado === 'BORRADOR',
    puedeCerrar: estado === 'ABIERTA',
  };
}
