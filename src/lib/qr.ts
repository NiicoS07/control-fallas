import { randomUUID } from "crypto";

export function generarCodigoQR(prefix = "EQP") {
  // cadena única legible, no adivinable
  return `${prefix}-${Date.now().toString(36)}-${randomUUID().slice(0,8)}`.toUpperCase();
}
