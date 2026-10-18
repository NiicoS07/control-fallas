/**
 * Helpers puros del chat del detalle de ticket (RF024).
 *
 * Viven fuera del componente para poder probarlos con `node:test`
 * (ver `apps/web/tests/ticket-chat.test.ts`) y porque son la parte delicada
 * de la vista en vivo: el comentario propio se manda por REST y vuelve a
 * llegar en el refetch que dispara el `EventFrame`, así que hay que
 * reconciliarlo para no mostrarlo dos veces.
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
  /** El POST falló: la burbuja queda a la vista para reintentar o descartar. */
  fallo?: boolean;
  /**
   * Mayor id de comentario que ya mostraba el servidor cuando se creó esta
   * burbuja local. La copia del servidor del mensaje propio tiene que traer un
   * id mayor, así un mensaje anterior con el mismo texto nunca se confunde con
   * este (ver `localesPendientes`).
   */
  desdeId?: number;
  /**
   * Columna real (`ComentarioTicket.esSistema`). Si no viene (datos locales
   * antes de que el servidor confirme, o un cliente viejo), `esComentarioDeSistema`
   * cae a la heurística de texto.
   */
  esSistema?: boolean | null;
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

/** Mayor id numérico de una lista del servidor; 0 si todavía no hay ninguno. */
export function idMaximo(comentarios: readonly ComentarioChat[]): number {
  return comentarios.reduce(
    (maximo, comentario) => (typeof comentario.id === 'number' && comentario.id > maximo ? comentario.id : maximo),
    0,
  );
}

/** Mismo autor y mismo texto: el par candidato a ser el mismo mensaje. */
function mismoMensaje(a: ComentarioChat, b: ComentarioChat): boolean {
  return (a.autorId ?? null) === (b.autorId ?? null) && a.mensaje.trim() === b.mensaje.trim();
}

/**
 * Los locales que el servidor todavía no reconoce.
 *
 * Se descartan los que ya aparecen por id y también los que aparecen por
 * (autor, texto): el POST puede estar todavía en vuelo cuando el refetch del
 * evento ya trae el comentario real, y sin esta pasada el mensaje se vería dos
 * veces. El emparejamiento por texto es uno a uno y solo contra comentarios
 * más nuevos que la burbuja (`desdeId`), así dos mensajes idénticos legítimos
 * no se tapan entre sí.
 */
export function localesPendientes<T extends ComentarioChat>(
  servidor: readonly ComentarioChat[],
  locales: readonly T[],
): T[] {
  const idsServidor = new Set(servidor.map(claveComentario));
  const consumidos = new Set<string>();

  // Un local que ya coincide por id consume su copia del servidor antes de que
  // alguna otra burbuja pueda emparejarse con ella por texto.
  for (const local of locales) {
    const clave = claveComentario(local);
    if (idsServidor.has(clave)) consumidos.add(clave);
  }

  return locales.filter((local) => {
    if (idsServidor.has(claveComentario(local))) return false;

    const gemelo = servidor.find(
      (comentario) =>
        typeof comentario.id === 'number' &&
        comentario.id > (local.desdeId ?? 0) &&
        !consumidos.has(claveComentario(comentario)) &&
        mismoMensaje(comentario, local),
    );
    if (!gemelo) return true;

    consumidos.add(claveComentario(gemelo));
    return false;
  });
}

/**
 * Une los comentarios del servidor con los locales que siguen sin confirmar
 * (optimistas o fallidos). Ante el mismo mensaje gana siempre la copia del
 * servidor, que es la canónica.
 */
export function fusionarComentarios(
  servidor: readonly ComentarioChat[],
  locales: readonly ComentarioChat[],
): ComentarioChat[] {
  return ordenarComentarios([...servidor, ...localesPendientes(servidor, locales)]);
}

/** Un mensaje es propio si lo acabamos de mandar o si lo firmó nuestro usuario. */
export function esComentarioPropio(
  comentario: ComentarioChat,
  miAutorId: string | null | undefined,
): boolean {
  if (comentario.pendiente || comentario.fallo) return true;
  return !!miAutorId && comentario.autorId === miAutorId;
}

/**
 * Marcas con las que las rutas de `api/tickets/*` escribían los comentarios de
 * sistema antes de que `ComentarioTicket.esSistema` existiera como columna
 * real:
 *
 * - `[Cancelacion] …` (`cancelar`), `[Edicion] …` (`editar`),
 *   `[Reapertura] …` (`reabrir`), `[Cierre] …` (`close`);
 * - `«nombre» tomo este ticket.` (`asignar`) y `«nombre» libero este ticket.`
 *   (`liberar`).
 *
 * Se aceptan además las variantes acentuadas por si alguna ruta las escribió
 * así en el pasado. Solo se usa como respaldo (ver `esComentarioDeSistema`)
 * para que los comentarios históricos, ya marcados por el backfill de la
 * migración, se sigan viendo igual si por algún motivo el campo no llega.
 */
const PREFIJOS_SISTEMA = [
  '[cancelacion]',
  '[cancelación]',
  '[edicion]',
  '[edición]',
  '[reapertura]',
  '[cierre]',
];

const FRASES_SISTEMA = [/\stom[oó] este ticket\.$/i, /\sliber[oó] este ticket\.$/i];

function esComentarioDeSistemaPorTexto(comentario: Pick<ComentarioChat, 'mensaje'>): boolean {
  const texto = comentario.mensaje.trim();
  const enMinusculas = texto.toLowerCase();
  if (PREFIJOS_SISTEMA.some((prefijo) => enMinusculas.startsWith(prefijo))) return true;
  return FRASES_SISTEMA.some((frase) => frase.test(texto));
}

/**
 * Un aviso de sistema se reconoce por la columna `esSistema`. La heurística de
 * texto queda solo de respaldo para cuando el campo no viene (datos locales
 * antes de que el servidor confirme, o un cliente viejo).
 */
export function esComentarioDeSistema(comentario: Pick<ComentarioChat, 'mensaje' | 'esSistema'>): boolean {
  if (typeof comentario.esSistema === 'boolean') return comentario.esSistema;
  return esComentarioDeSistemaPorTexto(comentario);
}

/**
 * Cuántos mensajes de otra persona aparecieron respecto de la lista anterior.
 * Alimenta el aviso suave de "Mensaje nuevo" cuando quien mira está leyendo
 * más arriba en el chat. Los avisos de sistema no interrumpen la lectura.
 */
export function mensajesNuevosDeOtros(
  idsPrevios: ReadonlySet<string>,
  actuales: readonly ComentarioChat[],
  miAutorId: string | null | undefined,
): number {
  return actuales.filter(
    (comentario) =>
      !idsPrevios.has(claveComentario(comentario)) &&
      !esComentarioPropio(comentario, miAutorId) &&
      !esComentarioDeSistema(comentario),
  ).length;
}
