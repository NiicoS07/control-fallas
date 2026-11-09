import { randomUUID } from 'crypto';
import { NextResponse } from 'next/server';

export type ErrorCode =
  | 'BAD_REQUEST'
  | 'INVALID_OPERATION'
  | 'AUTH_REQUIRED'
  | 'AUTH_EXPIRED'
  | 'AUTH_REVOKED'
  | 'PRINCIPAL_INACTIVE'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'CONFLICT'
  // POST /api/tickets: uno o mas equipos del reporte ya tienen un ticket
  // activo (ni CERRADO ni CANCELADO). Es aditivo sobre CONFLICT, que sigue
  // cubriendo los demas 409 de esta ruta: un cliente que no lo reconozca
  // sigue viendo el mismo 409 generico de siempre.
  | 'EQUIPO_CON_TICKET_ACTIVO'
  | 'DEVICE_VERSION_CONFLICT'
  | 'TOKEN_OWNED'
  // The QR render CAS has its own 409 so the client knows to retry with a
  // fresh Idempotency-Key rather than replaying the stale render.
  | 'QR_RENDER_STALE'
  // Comentar un ticket CERRADO o CANCELADO tiene su propio 409 para que el
  // cliente lo muestre como "el ticket esta cerrado" y no como un error de red
  // que convenga reintentar.
  | 'TICKET_CLOSED'
  | 'LAST_ADMIN'
  | 'IDEMPOTENCY_KEY_REQUIRED'
  | 'INVALID_IDEMPOTENCY_KEY'
  | 'IDEMPOTENCY_KEY_REUSED'
  | 'IDEMPOTENCY_IN_FLIGHT'
  // Postgres abortó la transacción Serializable por contención (deadlock o
  // conflicto de escritura) y los reintentos acotados de withIdempotency se
  // agotaron. Nunca un 500: el cliente puede reintentar, con la misma clave
  // o una nueva, de inmediato.
  | 'WRITE_CONFLICT'
  // POST /api/auth/renew: dos renovaciones concurrentes del MISMO token
  // (mismo sessionId original) chocan reusando ese sessionId; la perdedora
  // recibe esto en vez de una excepcion cruda. El cliente debe tratarlo
  // igual que un 5xx (reintentar, nunca como el 401 que cerraria sesion).
  | 'RENEW_CONFLICT'
  | 'RATE_LIMITED'
  | 'ENDPOINT_RETIRED'
  | 'GLOBAL_IDENTITY_CONFLICT'
  | 'TENANT_SUSPENDED'
  | 'TENANT_ACCESS_STALE'
  | 'PLATFORM_FORBIDDEN'
  | 'TENANT_STATE_CONFLICT'
  | 'TENANT_VERSION_CONFLICT'
  | 'TENANT_NOT_READY'
  | 'TENANT_QUOTA_EXCEEDED'
  | 'QUOTA_VERSION_CONFLICT'
  | 'BRANDING_VERSION_CONFLICT'
  | 'MAIL_TEMPLATE_VERSION_CONFLICT'
  | 'REPORT_TEMPLATE_VERSION_CONFLICT'
  | 'ONBOARDING_VERSION_CONFLICT'
  | 'PRIMARY_ADMIN_REQUIRED'
  | 'USER_VERSION_CONFLICT'
  // Una credencial de sala sin ningun equipo propio asignado a un espacio
  // (el equipo quedo sin laboratorio/aula, o no tiene equipo) no es lo mismo
  // que pedir el espacio de otra credencial: el escritorio debe mostrar un
  // mensaje propio ("avisa al administrador"), no el FORBIDDEN generico.
  | 'CREDENCIAL_SIN_EQUIPO'
  | 'CREDENCIAL_SIN_LABORATORIO'
  // PUT /api/laboratorios|aulas/[id] con layoutJson y confirmUnassign: el
  // cliente declara que equipos espera desasignar con este guardado, pero la
  // membresia real en la base (no el snapshot que el cliente cargo al abrir
  // el editor) desasigna alguno que no estaba en esa lista -- un equipo
  // asignado por fuera del editor, o un guardado ajeno que ya se commiteo
  // mientras este cliente editaba. El comando rechaza el guardado entero en
  // vez de desasignarlo en silencio; `details.equiposDesasignados` trae la
  // lista real para que el cliente reabra el modal de confirmacion con ella.
  | 'LAYOUT_IMPACT_MISMATCH'
  // Requerimientos semestrales. Los cuatro son aditivos sobre CONFLICT, que
  // sigue cubriendo los demas 409 del modulo (un periodo repetido, por
  // ejemplo); un cliente que no los reconozca ve el 409 generico.
  //
  // La campana cambio entre la lectura y el comando (CAS de `version`), igual
  // que los *_VERSION_CONFLICT de tenant/branding/plantillas.
  | 'REQUIREMENT_CAMPAIGN_VERSION_CONFLICT'
  | 'REQUIREMENT_RESPONSE_VERSION_CONFLICT'
  // Transicion de estado invalida: abrir algo que no esta en BORRADOR, o
  // cerrar algo que no esta ABIERTA.
  | 'REQUIREMENT_CAMPAIGN_STATE_CONFLICT'
  // Se intento escribir una respuesta de una campana que no esta ABIERTA. Como
  // TICKET_CLOSED, tiene su propio codigo para que el cliente lo muestre como
  // "la campana esta cerrada" y no como un error que convenga reintentar.
  | 'REQUIREMENT_CAMPAIGN_NOT_OPEN'
  // DELETE de un laboratorio o un aula que todavia tiene historial colgando.
  // Aditivos sobre CONFLICT igual que EQUIPO_CON_TICKET_ACTIVO: las FK de
  // RespuestaRequerimientos y RegistroMantencion son RESTRICT a proposito (se
  // preserva el historico en vez de borrarlo en cascada), asi que el borrado se
  // rechaza con un mensaje que dice QUE lo esta bloqueando en vez del 500 crudo
  // de la FK. `details` trae cuantas filas hay de cada tipo.
  | 'ESPACIO_CON_REQUERIMIENTOS'
  | 'ESPACIO_CON_MANTENCIONES'
  | 'INTERNAL_ERROR';

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: ErrorCode,
    message: string,
    public readonly details?: unknown,
    public readonly headers: Record<string, string> = {},
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export type StoredHttpOutcome = {
  status: number;
  mediaType: string | null;
  headers: Record<string, string>;
  body: Uint8Array;
};

export type RequestMeta = {
  requestId: string;
  serverTime: string;
};

export function createRequestMeta(requestId: string = randomUUID()): RequestMeta {
  return { requestId, serverTime: new Date().toISOString() };
}

function encodeJson(value: unknown): Uint8Array {
  return new TextEncoder().encode(JSON.stringify(value));
}

export function successOutcome(
  data: unknown,
  meta: RequestMeta,
  status = 200,
  headers: Record<string, string> = {},
): StoredHttpOutcome {
  return {
    status,
    mediaType: 'application/json',
    headers,
    body: encodeJson({ data, meta }),
  };
}

export function emptyOutcome(status = 204, headers: Record<string, string> = {}): StoredHttpOutcome {
  return { status, mediaType: null, headers, body: new Uint8Array() };
}

export function errorOutcome(error: ApiError, meta: RequestMeta): StoredHttpOutcome {
  const payload: Record<string, unknown> = {
    code: error.code,
    message: error.message,
  };
  if (error.details !== undefined) payload.details = error.details;

  return {
    status: error.status,
    mediaType: 'application/json',
    headers: error.headers,
    body: encodeJson({ error: payload, meta }),
  };
}

export function responseFromOutcome(outcome: StoredHttpOutcome): NextResponse {
  const headers = new Headers(outcome.headers);
  if (outcome.mediaType) headers.set('content-type', outcome.mediaType);
  const body = outcome.status === 204 ? null : outcome.body;
  return new NextResponse(body as BodyInit | null, { status: outcome.status, headers });
}

export function jsonSuccess(
  data: unknown,
  options: { requestId?: string; status?: number; headers?: Record<string, string> } = {},
): NextResponse {
  return responseFromOutcome(
    successOutcome(
      data,
      createRequestMeta(options.requestId),
      options.status ?? 200,
      options.headers,
    ),
  );
}

export function jsonError(error: ApiError, requestId?: string): NextResponse {
  return responseFromOutcome(errorOutcome(error, createRequestMeta(requestId)));
}

export function toApiError(error: unknown): ApiError {
  if (error instanceof ApiError) return error;
  return new ApiError(500, 'INTERNAL_ERROR', 'Error interno del servidor');
}
