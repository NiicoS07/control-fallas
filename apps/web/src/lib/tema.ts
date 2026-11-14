/**
 * Resolución del tema (claro/oscuro) a partir de la preferencia guardada.
 *
 * El script del <head> (app/layout.tsx) repite esta misma regla en JavaScript
 * plano para pintar el tema correcto ANTES de la hidratación; si cambias una,
 * cambia la otra.
 */

export type Tema = "light" | "dark";
export type PreferenciaTema = Tema | "system";

export function esPreferenciaTema(valor: unknown): valor is PreferenciaTema {
  return valor === "light" || valor === "dark" || valor === "system";
}

/** Sin valor guardado (o inválido) se sigue el sistema. */
export function normalizarPreferenciaTema(guardado: unknown): PreferenciaTema {
  return esPreferenciaTema(guardado) ? guardado : "system";
}

export function resolverTema(preferencia: PreferenciaTema, sistemaOscuro: boolean): Tema {
  if (preferencia === "system") return sistemaOscuro ? "dark" : "light";
  return preferencia;
}
