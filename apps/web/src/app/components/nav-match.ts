export type AccesoNav = "todos" | "mantenciones" | "admin";

export function puedeVerAccesoNav(acceso: AccesoNav | undefined, rol: string | undefined): boolean {
  if (!acceso || acceso === "todos") return true;
  if (acceso === "admin") return rol === "ADMIN";
  return rol === "ADMIN" || rol === "SOPORTE_TECNICO";
}

export function enlacesVisiblesPorRol<T extends { acceso?: AccesoNav; soloAdmin?: boolean }>(
  enlaces: T[],
  rol: string | undefined,
): T[] {
  return enlaces.filter((enlace) =>
    (!enlace.soloAdmin || rol === "ADMIN") && puedeVerAccesoNav(enlace.acceso, rol),
  );
}

/** Only a menu with at least two visible destinations needs a dropdown. */
export function requiereDesplegable(cantidadEnlacesVisibles: number): boolean {
  return cantidadEnlacesVisibles > 1;
}

/** Returns the longest menu route that matches the current path by segment. */
export function rutaMasEspecifica(
  pathname: string | null | undefined,
  rutas: string[],
): string | null {
  if (!pathname) return null;
  return rutas
    .filter((ruta) => pathname === ruta || pathname.startsWith(`${ruta}/`))
    .sort((a, b) => b.length - a.length)[0] ?? null;
}
