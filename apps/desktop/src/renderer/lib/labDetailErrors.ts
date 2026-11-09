// Traduccion del error de `lab.desktopDetail` a un texto claro para la sala.
// Separado de MainScreen.tsx para poder probarlo sin React, igual que
// ticketCreateErrors.ts.

export function describirErrorLaboratorio(code: string | undefined): string {
  if (code === 'CREDENCIAL_SIN_LABORATORIO') {
    return 'Esta credencial no tiene laboratorio asignado. Avisa al administrador.';
  }
  if (code === 'CREDENCIAL_SIN_EQUIPO') {
    return 'Esta sala no tiene un equipo asignado. Avisa al administrador.';
  }
  // Cualquier otro codigo (FORBIDDEN de otro espacio, NOT_FOUND, etc.) no
  // tiene traduccion propia: se mantiene un texto generico, pero sin perder
  // el codigo, que sigue siendo util para soporte/debugging.
  return code ? `No se pudo cargar el laboratorio (${code})` : 'No se pudo cargar el laboratorio.';
}
