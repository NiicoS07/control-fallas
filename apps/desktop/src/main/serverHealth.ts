// Red hacia el servidor elegido por el usuario, sin seguir redirects.
//
// `fetch` sigue 3xx por defecto y la segunda petición no vuelve a pasar por
// `validateServerUrl`: un servidor que pasó la validación inicial podría
// responder con un `Location` hacia loopback/LAN/metadata-cloud y el proceso
// main (con la red completa del usuario, no el renderer sandboxed) terminaría
// pegándole a ese destino sin ningún chequeo. Por eso toda petición hacia el
// servidor configurado usa `redirect: 'manual'` y trata cualquier 3xx como
// falla en vez de seguirlo. Sin imports propios para poder usarse (y
// probarse) desde cualquier módulo sin acarrear dependencias.

export class RedirectNotAllowedError extends Error {
  status: number;
  constructor(status: number) {
    super('REDIRECT_NOT_ALLOWED');
    this.name = 'RedirectNotAllowedError';
    this.status = status;
  }
}

export function isRedirectResponse(response: { status: number; type?: string }): boolean {
  return response.type === 'opaqueredirect' || (response.status >= 300 && response.status < 400);
}

export async function fetchNoRedirect(url: string, init: RequestInit = {}): Promise<Response> {
  const response = await fetch(url, { ...init, redirect: 'manual' });
  if (isRedirectResponse(response)) throw new RedirectNotAllowedError(response.status);
  return response;
}
