/**
 * UUID v4 para claves de idempotencia y ids temporales del cliente.
 *
 * `crypto.randomUUID()` solo existe en contextos seguros (HTTPS o localhost):
 * entrando por `http://<IP-de-la-LAN>` (desarrollo desde otro equipo o el celular)
 * es `undefined` y cualquier escritura fallaba antes de salir del navegador.
 * `crypto.getRandomValues` sí está disponible en todos los contextos.
 */
export function newUuid(): string {
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === "function") return c.randomUUID();
  const bytes = new Uint8Array(16);
  if (c && typeof c.getRandomValues === "function") {
    c.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 16; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
