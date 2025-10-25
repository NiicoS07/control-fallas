import { randomBytes, randomUUID } from 'crypto';

/**
 * Genera un token único para verificación de email
 */
export function generateVerificationToken(): string {
  return randomUUID();
}

/**
 * Genera un token único para reseteo de contraseña
 */
export function generateResetToken(): string {
  return randomBytes(32).toString('hex');
}

/**
 * Genera un código de docente único (formato: DOC-XXXXXX)
 */
export function generateDocenteCode(): string {
  const code = randomBytes(3).toString('hex').toUpperCase();
  return `DOC-${code}`;
}

/**
 * Calcula la fecha de expiración de un token (48 horas por defecto)
 */
export function getTokenExpiration(hours: number = 48): Date {
  const expiration = new Date();
  expiration.setHours(expiration.getHours() + hours);
  return expiration;
}

/**
 * Verifica si un token ha expirado
 */
export function isTokenExpired(expirationDate: Date | null): boolean {
  if (!expirationDate) return true;
  return new Date() > expirationDate;
}
