/** Desktop display metadata must not contain a floor's other laboratories or
 * stale equipment snapshots nested in a space's layout. The lab endpoints
 * return their own, separately hydrated layout as the only layout payload. */
export const desktopFloorSelect = { id: true, nombre: true, numero: true } as const;
export const desktopSpaceSelect = {
  id: true, nombre: true, numero: true, piso: { select: desktopFloorSelect },
} as const;
