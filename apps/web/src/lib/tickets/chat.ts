/**
 * Helpers puros del chat del detalle de ticket (RF024).
 *
 * Viven fuera del componente para poder probarlos con `node:test`
 * (ver `apps/web/tests/ticket-chat.test.ts`) y porque son la parte delicada
 * de la vista en vivo: el comentario propio se manda por REST y vuelve a
 * llegar en el refetch que dispara el `EventFrame`, así que hay que
 * deduplicar por id para no mostrarlo dos veces.
 */

export interface ComentarioChat {
  /** `string` => mensaje optimista local que todavía no tiene id del servidor. */
  id: number | string;
  mensaje: string;
  autorId?: string | null;
  autorNombre?: string | null;
  autorTipo?: string | null;
  createdAt: string;
  /** En vuelo: ya se ve en el chat pero el POST todavía no confirmó. */
  pendiente?: boolean;
}

export function claveComentario(comentario: Pick<ComentarioChat, 'id'>): string {
  return String(comentario.id);
}

function marcaDeTiempo(comentario: Pick<ComentarioChat, 'createdAt'>): number {
  const valor = new Date(comentario.createdAt).getTime();
  return Number.isFinite(valor) ? valor : 0;
}

/**
 * Desempate cuando dos comentarios comparten `createdAt`: los ids numéricos
 * (servidor) van en orden y antes que los temporales (locales), que son por
 * definición lo último que escribió quien está mirando.
 */
function compararIds(a: ComentarioChat, b: ComentarioChat): number {
  const aNumerico = typeof a.id === 'number';
  const bNumerico = typeof b.id === 'number';
  if (aNumerico && bNumerico) return (a.id as number) - (b.id as number);
  if (aNumerico) return -1;
  if (bNumerico) return 1;
  return String(a.id).localeCompare(String(b.id));
}

/** Orden de lectura del chat: el más viejo arriba, el más nuevo abajo. */
export function ordenarComentarios(comentarios: readonly ComentarioChat[]): ComentarioChat[] {
  return [...comentarios].sort((a, b) => marcaDeTiempo(a) - marcaDeTiempo(b) || compararIds(a, b));
}

/**
 * Une los comentarios del servidor con los locales (optimistas, o ya
 * confirmados por el POST pero todavía ausentes del último refetch) y
 * deduplica por id. Ante el mismo id gana la copia del servidor, que es la
 * canónica.
 */
export function fusionarComentarios(
  servidor: readonly ComentarioChat[],
  locales: readonly ComentarioChat[],
): ComentarioChat[] {
  const porId = new Map<string, ComentarioChat>();
  for (const comentario of servidor) porId.set(claveComentario(comentario), comentario);
  for (const comentario of locales) {
    const clave = claveComentario(comentario);
    if (!porId.has(clave)) porId.set(clave, comentario);
  }
  return ordenarComentarios([...porId.values()]);
}

/** Los locales que el servidor todavía no devolvió; el resto ya se puede soltar. */
export function localesPendientes(
  servidor: readonly ComentarioChat[],
  locales: readonly ComentarioChat[],
): ComentarioChat[] {
  const idsServidor = new Set(servidor.map(claveComentario));
  return locales.filter((comentario) => !idsServidor.has(claveComentario(comentario)));
}

/** Un mensaje es propio si lo acabamos de mandar o si lo firmó nuestro usuario. */
export function esComentarioPropio(
  comentario: ComentarioChat,
  miAutorId: string | null | undefined,
): boolean {
  if (comentario.pendiente) return true;
  return !!miAutorId && comentario.autorId === miAutorId;
}

/**
 * Cuántos mensajes de otra persona aparecieron respecto de la lista anterior.
 * Alimenta el aviso suave de "Mensaje nuevo" cuando quien mira está leyendo
 * más arriba en el chat.
 */
export function mensajesNuevosDeOtros(
  idsPrevios: ReadonlySet<string>,
  actuales: readonly ComentarioChat[],
  miAutorId: string | null | undefined,
): number {
  return actuales.filter(
    (comentario) =>
      !idsPrevios.has(claveComentario(comentario)) && !esComentarioPropio(comentario, miAutorId),
  ).length;
}
