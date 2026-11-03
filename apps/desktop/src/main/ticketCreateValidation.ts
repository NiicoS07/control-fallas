// Validacion liviana del body de 'ticket.create' en el proceso main, de
// defensa en profundidad: la validacion que manda es la del servidor, esto
// solo evita que un body con una forma absurda (tipo inventado, un string
// donde va un numero) llegue siquiera a armar la peticion HTTP.
//
// Separado de main.ts (que depende de Electron y no se puede importar en un
// test de Node) para poder probarlo directamente, mismo patron que
// serverUrl.ts / requestEpoch.ts / sessionStartup.ts.
//
// Cubre el body de una falla (equipos con tipoFallaId/descripcion,
// prioridad) y el de una solicitud (titulo, descripcionGeneral,
// alcanceEspacioCompleto, equipos sin tipoFallaId) por igual: ningun campo es
// obligatorio aqui -- esa es la regla del servidor, no la de esta capa --
// cada uno se valida solo si vino.

export const TIPOS_REPORTE_CONOCIDOS = new Set(['FALLA', 'MANTENCION', 'SOLICITUD']);

const TICKET_CREATE_BODY_KEYS = [
  'equipos',
  'titulo',
  'descripcionGeneral',
  'tipo',
  'prioridad',
  'alcanceEspacioCompleto',
  'categoriaMantencionId',
];

export function validateTicketCreateBody(body: unknown): void {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('INVALID_INPUT');
  const record = body as Record<string, unknown>;
  const keys = Object.keys(record);
  if (keys.some((key) => !TICKET_CREATE_BODY_KEYS.includes(key))) throw new Error('INVALID_INPUT');
  if ('tipo' in record && (typeof record.tipo !== 'string' || !TIPOS_REPORTE_CONOCIDOS.has(record.tipo))) throw new Error('INVALID_INPUT');
  if ('titulo' in record && typeof record.titulo !== 'string') throw new Error('INVALID_INPUT');
  if ('descripcionGeneral' in record && typeof record.descripcionGeneral !== 'string') throw new Error('INVALID_INPUT');
  if ('prioridad' in record && typeof record.prioridad !== 'string') throw new Error('INVALID_INPUT');
  if ('alcanceEspacioCompleto' in record && typeof record.alcanceEspacioCompleto !== 'boolean') throw new Error('INVALID_INPUT');
  if ('categoriaMantencionId' in record && record.categoriaMantencionId !== null && typeof record.categoriaMantencionId !== 'number') {
    throw new Error('INVALID_INPUT');
  }
  if ('equipos' in record) {
    if (!Array.isArray(record.equipos)) throw new Error('INVALID_INPUT');
    for (const item of record.equipos) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) throw new Error('INVALID_INPUT');
      if (typeof item.equipoId !== 'number') throw new Error('INVALID_INPUT');
      if ('tipoFallaId' in item && item.tipoFallaId !== null && typeof item.tipoFallaId !== 'number') throw new Error('INVALID_INPUT');
      if ('descripcion' in item && typeof item.descripcion !== 'string') throw new Error('INVALID_INPUT');
    }
  }
}
