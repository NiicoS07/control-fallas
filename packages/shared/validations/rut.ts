/**
 * Validación y formato de RUT chileno con algoritmo módulo 11
 */

/**
 * Limpia el RUT dejando solo números y dígito verificador
 */
export function cleanRut(rut: string): string {
  return rut.replace(/[^0-9kK]/g, '').toUpperCase();
}

/**
 * Calcula el dígito verificador usando módulo 11
 */
export function calculateDV(rut: string): string {
  const cleanedRut = rut.replace(/[^0-9]/g, '');
  let sum = 0;
  let multiplier = 2;

  // Recorrer el RUT de derecha a izquierda
  for (let i = cleanedRut.length - 1; i >= 0; i--) {
    sum += parseInt(cleanedRut[i]) * multiplier;
    multiplier = multiplier === 7 ? 2 : multiplier + 1;
  }

  const remainder = sum % 11;
  const dv = 11 - remainder;

  if (dv === 11) return '0';
  if (dv === 10) return 'K';
  return dv.toString();
}

/**
 * Valida si un RUT es válido usando módulo 11
 */
export function validateRut(rut: string): boolean {
  if (!rut || rut.trim() === '') return false;

  const cleaned = cleanRut(rut);

  // Debe tener al menos 2 caracteres (1 número + 1 DV)
  if (cleaned.length < 2) return false;

  // Separar número del dígito verificador
  const rutNumber = cleaned.slice(0, -1);
  const providedDV = cleaned.slice(-1);

  // Validar que el número sea válido
  if (!/^\d+$/.test(rutNumber)) return false;

  // Validar que el RUT sea mayor o igual a 1.000.000 para evitar coincidencias con módulo 11
  const rutNumeric = parseInt(rutNumber, 10);
  if (rutNumeric < 1000000) return false;

  // Calcular DV esperado
  const expectedDV = calculateDV(rutNumber);

  return providedDV === expectedDV;
}

/**
 * Formatea un RUT con puntos y guion (ej: 12.345.678-9)
 */
export function formatRut(rut: string): string {
  const cleaned = cleanRut(rut);
  if (cleaned.length < 2) return cleaned;

  const rutNumber = cleaned.slice(0, -1);
  const dv = cleaned.slice(-1);

  // Agregar puntos cada 3 dígitos
  const formatted = rutNumber.replace(/\B(?=(\d{3})+(?!\d))/g, '.');

  return `${formatted}-${dv}`;
}

/**
 * Formatea RUT mientras el usuario escribe
 * Mantiene puntos y guion automáticamente
 */
export function formatRutInput(value: string): string {
  const cleaned = cleanRut(value);

  if (cleaned.length === 0) return '';
  if (cleaned.length === 1) return cleaned;

  // Separar número y DV
  const rutNumber = cleaned.slice(0, -1);
  const dv = cleaned.slice(-1);

  // Formatear con puntos
  let formatted = rutNumber.replace(/\B(?=(\d{3})+(?!\d))/g, '.');

  // Agregar guion solo si hay DV
  if (dv) {
    formatted += `-${dv}`;
  }

  return formatted;
}

/**
 * Parsea un RUT formateado a solo números y DV (sin puntos ni guion)
 * Para guardar en la BD
 */
export function parseRut(rut: string): string {
  return cleanRut(rut);
}
