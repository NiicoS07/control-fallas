import { newUuid } from '@/lib/uuid';
export class RestClientError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code?: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'RestClientError';
  }
}

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function normalizedJsonResponse(response: Response, value: unknown): Response {
  const envelope = value as {
    data?: unknown;
    error?: { code?: string; message?: string; details?: unknown };
  };
  const normalized = Object.prototype.hasOwnProperty.call(envelope, 'data')
    ? envelope.data
    : envelope.error
      ? { error: envelope.error.message ?? 'Error de API', code: envelope.error.code, details: envelope.error.details }
      : value;
  const headers = new Headers(response.headers);
  headers.set('content-type', 'application/json');
  return new Response(JSON.stringify(normalized), { status: response.status, statusText: response.statusText, headers });
}

/**
 * Browser REST boundary. A mutation key is allocated once per logical call and
 * reused for network/in-flight retries. JSON envelopes are unwrapped so all web
 * consumers observe domain payloads while the wire contract remains normative.
 */
export async function apiFetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  const method = (init.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase();
  const headers = new Headers(input instanceof Request ? input.headers : undefined);
  new Headers(init.headers).forEach((value, key) => headers.set(key, value));
  if (MUTATING_METHODS.has(method) && !headers.has('idempotency-key')) {
    headers.set('idempotency-key', newUuid());
  }

  let response: Response | undefined;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      response = await globalThis.fetch(input, { ...init, method, headers });
      if (response.status !== 409 && response.status !== 503) break;
      const payload = await response.clone().json().catch(() => null) as { error?: { code?: string } } | null;
      // Mismas credenciales de reintento que un 409 IDEMPOTENCY_IN_FLIGHT:
      // misma idempotency-key (ya fijada arriba, reutilizada en cada vuelta
      // del loop), respeta Retry-After. 503 WRITE_CONFLICT es la contencion
      // de escritura que withIdempotency reporta cuando se le agotan sus
      // propios reintentos del lado del servidor (ticket
      // deadlock-crear-ticket) -- casi siempre se resuelve sola si el
      // cliente espera un momento y reintenta.
      const code = payload?.error?.code;
      const retryable = (response.status === 409 && code === 'IDEMPOTENCY_IN_FLIGHT')
        || (response.status === 503 && code === 'WRITE_CONFLICT');
      if (!retryable || attempt === 2) break;
      const retrySeconds = Math.min(2, Math.max(0, Number(response.headers.get('retry-after')) || 1));
      await new Promise((resolve) => setTimeout(resolve, retrySeconds * 1000));
    } catch (error) {
      // Una petición cancelada por cambio de filtro/desmontaje no es un fallo
      // transitorio y no debe reintentarse con la misma señal abortada.
      if (init.signal?.aborted) throw error;
      if (attempt === 2) throw error;
    }
  }
  if (!response) throw new RestClientError('La API no respondio', 0);
  const contentType = response.headers.get('content-type') ?? '';
  if (response.status === 204 || !contentType.includes('application/json')) return response;
  const value = await response.clone().json();
  return normalizedJsonResponse(response, value);
}

export async function apiJson<T>(input: RequestInfo | URL, init: RequestInit = {}): Promise<T> {
  const response = await apiFetch(input, init);
  const payload = response.status === 204 ? undefined : await response.json();
  if (!response.ok) {
    const error = payload as { error?: string; code?: string; details?: unknown } | undefined;
    throw new RestClientError(error?.error ?? `HTTP ${response.status}`, response.status, error?.code, error?.details);
  }
  return payload as T;
}
