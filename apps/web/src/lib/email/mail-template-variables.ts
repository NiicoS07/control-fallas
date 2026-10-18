import { AuthMailTemplate, RolUsuario } from '@prisma/client';

/**
 * Lista blanca de variables por tipo de correo (RF046). `rol` no aplica a
 * RESET_PASSWORD: un restablecimiento de clave no involucra el rol del
 * destinatario. La URL de accion (activar/restablecer) nunca es una
 * variable: el sistema la fija siempre, no es editable.
 */
export const MAIL_TEMPLATE_VARIABLES: Record<AuthMailTemplate, readonly string[]> = {
  [AuthMailTemplate.ACTIVATION]: ['nombre', 'institucion', 'rol', 'expiraEn'],
  [AuthMailTemplate.RESET_PASSWORD]: ['nombre', 'institucion', 'expiraEn'],
};

const ROL_LABELS: Record<string, string> = {
  [RolUsuario.ADMIN]: 'Administrador',
  [RolUsuario.SOPORTE_TECNICO]: 'Soporte Técnico',
  [RolUsuario.SUPERADMIN]: 'Superadministrador',
};

export function rolLabel(rol?: string | null): string {
  if (!rol) return '';
  return ROL_LABELS[rol] ?? rol;
}

/** Redondea al entero de horas mas cercano (minimo 1) para un texto estable tipo "48 horas". */
export function humanizeExpiry(expiresAt: Date, now: Date = new Date()): string {
  const hours = Math.max(1, Math.round((expiresAt.getTime() - now.getTime()) / (60 * 60 * 1000)));
  return hours === 1 ? '1 hora' : `${hours} horas`;
}

const VARIABLE_PATTERN = /\{\{\s*([a-zA-Z]+)\s*\}\}/g;

/** Nombres de variable `{{...}}` presentes en `text`, sin duplicados. */
export function extractVariables(text: string): string[] {
  const found = new Set<string>();
  for (const match of text.matchAll(VARIABLE_PATTERN)) found.add(match[1]);
  return [...found];
}

/**
 * Sustituye `{{variable}}` por su valor. Los valores se limpian de
 * saltos de linea (defensa en profundidad contra inyeccion de cabeceras si
 * alguna vez se usa el resultado como asunto) y, al insertarse como texto
 * JSX en el componente react-email, React los escapa automaticamente —
 * nunca se vuelcan como HTML crudo.
 */
export function substituteVariables(text: string, vars: Record<string, string>): string {
  return text.replace(VARIABLE_PATTERN, (full, name: string) => {
    const value = vars[name];
    return value !== undefined ? value.replace(/[\r\n]+/g, ' ') : full;
  });
}
