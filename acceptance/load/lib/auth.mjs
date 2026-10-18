// Login helpers para la prueba de carga: flujo NextAuth (CSRF + callback de
// credenciales) para cuentas web, y /api/auth/login-desktop para las
// credenciales de escritorio. Usan fetch nativo de Node; no dependen de
// ninguna librería de cookies.
import { randomUUID } from 'node:crypto';

function parseSetCookies(headers) {
  const raw = typeof headers.getSetCookie === 'function' ? headers.getSetCookie() : [];
  return raw.map((line) => line.split(';')[0]);
}

function mergeCookies(jar, newCookies) {
  const map = new Map(jar.map((c) => [c.split('=')[0], c]));
  for (const cookie of newCookies) map.set(cookie.split('=')[0], cookie);
  return [...map.values()];
}

export async function loginWeb(baseUrl, email, password) {
  let jar = [];

  const csrfRes = await fetch(`${baseUrl}/api/auth/csrf`);
  jar = mergeCookies(jar, parseSetCookies(csrfRes.headers));
  const { csrfToken } = await csrfRes.json();

  const body = new URLSearchParams({
    csrfToken,
    email,
    password,
    callbackUrl: `${baseUrl}/inicio`,
    json: 'true',
  });

  const callbackRes = await fetch(`${baseUrl}/api/auth/callback/credentials`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', cookie: jar.join('; ') },
    body: body.toString(),
    redirect: 'manual',
  });
  jar = mergeCookies(jar, parseSetCookies(callbackRes.headers));

  const hasSession = jar.some((c) => c.startsWith('next-auth.session-token=') || c.startsWith('__Secure-next-auth.session-token='));
  if (!hasSession) {
    throw new Error(`LOGIN_WEB_FAILED email=${email} status=${callbackRes.status}`);
  }
  return jar.join('; ');
}

export async function loginDesktop(baseUrl, username, password) {
  const res = await fetch(`${baseUrl}/api/auth/login-desktop`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'idempotency-key': randomUUID() },
    body: JSON.stringify({ username, password }),
  });
  if (!res.ok) throw new Error(`LOGIN_DESKTOP_FAILED username=${username} status=${res.status}`);
  const body = await res.json();
  // Toda respuesta exitosa de la API va envuelta como {data, meta} (ver
  // successOutcome/jsonSuccess en apps/web/src/lib/api/rest.ts).
  return body.data.session.accessToken;
}

export async function mintSocketToken(baseUrl, cookieHeader) {
  const res = await fetch(`${baseUrl}/api/realtime/socket-token`, {
    method: 'POST',
    headers: { cookie: cookieHeader },
  });
  if (!res.ok) throw new Error(`SOCKET_TOKEN_FAILED status=${res.status}`);
  const body = await res.json();
  return body.data.accessToken;
}
