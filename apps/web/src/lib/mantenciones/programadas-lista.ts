import { partitionTickets } from "@/lib/estados/presentacion";

export const ESTADO_FILTRO_PROGRAMADAS_DEFAULT = "todos";

export function distribuirMantencionesProgramadas<T extends { estado: string }>(
  filas: T[],
  estado: string,
): { visibles: T[]; cerradas: T[]; contraerCerradas: boolean } {
  const { open, closed } = partitionTickets(filas);
  if (estado === "todos") {
    return { visibles: open, cerradas: closed, contraerCerradas: true };
  }
  if (estado === "abiertas") {
    return { visibles: open, cerradas: [], contraerCerradas: false };
  }
  return {
    visibles: filas.filter((fila) => fila.estado.toUpperCase() === estado.toUpperCase()),
    cerradas: [],
    contraerCerradas: false,
  };
}
