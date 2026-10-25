// Validación y normalización de la URL del servidor elegida por el usuario.
// Función pura: sin IO, para poder probarla directo con node:test.

export interface ServerPreset {
  id: string;
  name: string;
  url: string;
}

export const PRESET_SERVERS: ServerPreset[] = [
  { id: 'local', name: 'Local', url: 'http://localhost:3000' },
  { id: 'production', name: 'Producción', url: 'https://control-fallas.dev' },
];

export type ServerUrlValidation =
  | { ok: true; url: string }
  | { ok: false; error: 'INVALID_URL' | 'PROTOCOL_NOT_ALLOWED' | 'CREDENTIALS_NOT_ALLOWED' | 'FRAGMENT_NOT_ALLOWED' | 'PATH_NOT_ALLOWED' | 'HOST_NOT_ALLOWED' | 'HTTPS_REQUIRED' };

// `URL#hostname` conserva los corchetes en literales IPv6 (p. ej. "[::1]"),
// así que hay que quitarlos antes de comparar contra direcciones conocidas.
function unwrapIpv6(hostname: string): string {
  return hostname.startsWith('[') && hostname.endsWith(']') ? hostname.slice(1, -1) : hostname;
}

// "0.0.0.0" y "::" ("sin destino") no son ni privados ni públicos: no deben
// aceptarse nunca, con cualquier protocolo.
function isUnspecifiedHost(hostname: string): boolean {
  const host = unwrapIpv6(hostname).toLowerCase();
  return host === '0.0.0.0' || host === '::';
}

function isPrivateOrLocalHost(hostname: string): boolean {
  const host = unwrapIpv6(hostname).toLowerCase();
  if (host === 'localhost' || host === '127.0.0.1' || host === '::1') return true;
  const ipv4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4) {
    const octets = ipv4.slice(1, 5).map(Number);
    if (octets.some(octet => octet > 255)) return false;
    const [a, b] = octets;
    if (a === 127) return true;
    if (a === 10) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    return false;
  }
  // IPv6: único local (fc00::/7) y link-local (fe80::/10). Ambos rangos
  // quedan determinados por el primer grupo hexadecimal.
  const firstHextet = host.split(':')[0];
  if (firstHextet.length > 0 && firstHextet.length <= 4) {
    if (/^f[cd]/.test(firstHextet)) return true;
    if (/^fe[89ab]/.test(firstHextet)) return true;
  }
  return false;
}

export function validateServerUrl(input: string): ServerUrlValidation {
  if (typeof input !== 'string' || !input.trim()) return { ok: false, error: 'INVALID_URL' };
  let parsed: URL;
  try {
    parsed = new URL(input.trim());
  } catch {
    return { ok: false, error: 'INVALID_URL' };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return { ok: false, error: 'PROTOCOL_NOT_ALLOWED' };
  if (parsed.username || parsed.password) return { ok: false, error: 'CREDENTIALS_NOT_ALLOWED' };
  if (parsed.hash) return { ok: false, error: 'FRAGMENT_NOT_ALLOWED' };
  if (parsed.pathname !== '' && parsed.pathname !== '/') return { ok: false, error: 'PATH_NOT_ALLOWED' };
  if (isUnspecifiedHost(parsed.hostname)) return { ok: false, error: 'HOST_NOT_ALLOWED' };
  if (parsed.protocol === 'http:' && !isPrivateOrLocalHost(parsed.hostname)) return { ok: false, error: 'HTTPS_REQUIRED' };
  return { ok: true, url: parsed.origin };
}

// Resolución del servidor activo. La URL guardada por el usuario gana sobre
// la variable de entorno, que gana sobre el valor por defecto empaquetado.
export type ServerUrlSource = 'saved' | 'env' | 'default';

export interface ResolvedServerUrl {
  url: string;
  source: ServerUrlSource;
}

export interface ResolveServerUrlOptions {
  saved?: string | null;
  envUrl?: string | null;
  packaged: boolean;
}

export function resolveServerUrl({ saved, envUrl, packaged }: ResolveServerUrlOptions): ResolvedServerUrl {
  const savedTrimmed = saved?.trim();
  if (savedTrimmed) return { url: savedTrimmed.replace(/\/$/, ''), source: 'saved' };
  const envTrimmed = envUrl?.trim();
  if (envTrimmed) return { url: envTrimmed.replace(/\/$/, ''), source: 'env' };
  return { url: packaged ? 'https://control-fallas.dev' : 'http://localhost:3000', source: 'default' };
}
