export type EntradaPerfil = {
  nombre: string;
  apellido: string;
  telefono: string;
  version: number;
};

export type ErrorPerfil = "nombre" | "apellido" | "telefono" | "version" | "campos";

export function validarPerfilEntrada(input: unknown): { ok: true; value: EntradaPerfil } | { ok: false; error: ErrorPerfil } {
  if (!input || typeof input !== "object" || Array.isArray(input)) return { ok: false, error: "campos" };
  const record = input as Record<string, unknown>;
  if (Object.keys(record).some((key) => !["nombre", "apellido", "telefono", "version"].includes(key))) return { ok: false, error: "campos" };
  if (typeof record.nombre !== "string" || typeof record.apellido !== "string" || typeof record.telefono !== "string" || typeof record.version !== "number" || !Number.isInteger(record.version)) return { ok: false, error: "campos" };
  const nombre = record.nombre.trim();
  const apellido = record.apellido.trim();
  const telefono = record.telefono.trim();
  if (!nombre || nombre.length > 80 || !/^[\p{L} .'-]+$/u.test(nombre)) return { ok: false, error: "nombre" };
  if (apellido.length > 80 || (apellido && !/^[\p{L} .'-]+$/u.test(apellido))) return { ok: false, error: "apellido" };
  if (telefono.length > 24 || !/^\+?[0-9\s().-]{7,24}$/.test(telefono)) return { ok: false, error: "telefono" };
  return { ok: true, value: { nombre, apellido, telefono, version: record.version } };
}

const ETIQUETAS_ROL: Record<string, string> = {
  ADMIN: "Administrador",
  SOPORTE_TECNICO: "Soporte técnico",
  DOCENTE: "Docente",
  SUPERADMIN: "Administrador de plataforma",
};

export function etiquetaRol(rol: string): string {
  return ETIQUETAS_ROL[rol] ?? "Usuario";
}

export function inicialesPerfil(nombre: string, apellido?: string | null): string {
  return [nombre, apellido].filter(Boolean).map((parte) => parte![0]).join("").toLocaleUpperCase("es-CL");
}
