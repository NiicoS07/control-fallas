/**
 * Validación y formato de teléfonos chilenos (+56 9)
 */

/**
 * Limpia el teléfono dejando solo números
 */
export function cleanPhone(phone: string): string {
  return phone.replace(/\D/g, '');
}

/**
 * Valida si un teléfono chileno es válido
 * Debe ser: 9 + 8 dígitos (ej: 912345678)
 */
export function validatePhone(phone: string): boolean {
  const cleaned = cleanPhone(phone);

  // Debe tener exactamente 9 dígitos
  if (cleaned.length !== 9) return false;

  // Debe empezar con 9
  if (!cleaned.startsWith('9')) return false;

  return true;
}

/**
 * Formatea teléfono para mostrar (+56 9 1234 5678)
 */
export function formatPhoneDisplay(phone: string): string {
  const cleaned = cleanPhone(phone);

  if (cleaned.length === 0) return '+56 9';
  if (cleaned.length === 1 && cleaned === '9') return '+56 9';

  // Si empieza con 9, quitarlo para el formato
  const number = cleaned.startsWith('9') ? cleaned.slice(1) : cleaned;

  if (number.length === 0) return '+56 9';
  if (number.length <= 4) return `+56 9 ${number}`;

  // Separar en grupos: 9 XXXX XXXX
  const part1 = number.slice(0, 4);
  const part2 = number.slice(4, 8);

  return `+56 9 ${part1}${part2 ? ' ' + part2 : ''}`;
}

/**
 * Formatea teléfono mientras el usuario escribe
 * Input visual: +56 9 ____ ____
 */
export function formatPhoneInput(value: string): string {
  // Limpiar todo excepto números
  const cleaned = cleanPhone(value);

  // Si está vacío, retornar vacío
  if (cleaned.length === 0) return '';

  // Limitar a 8 dígitos (los que van después del +56 9)
  const number = cleaned.slice(0, 8);

  // Formatear: XXXX XXXX
  if (number.length <= 4) {
    return number;
  }

  const part1 = number.slice(0, 4);
  const part2 = number.slice(4, 8);

  return `${part1} ${part2}`;
}

/**
 * Parsea un teléfono formateado a formato de BD (912345678)
 * El usuario escribe los 8 dígitos después del +56 9
 * Retorna con el 9 al inicio para guardar en BD
 */
export function parsePhone(phone: string): string {
  const cleaned = cleanPhone(phone);

  // Si está vacío, retornar vacío
  if (cleaned.length === 0) return '';

  // Agregar el 9 al inicio (el usuario solo escribe los 8 dígitos)
  return '9' + cleaned;
}

/**
 * Obtiene el placeholder para el input
 */
export function getPhonePlaceholder(): string {
  return '1234 5678';
}
