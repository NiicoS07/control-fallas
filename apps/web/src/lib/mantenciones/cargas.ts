type Fetcher = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

/** Una operación de carga: resumen/lista comparten el mismo filtro y se lanzan una sola vez. */
export function cargarResumenYLista(
  query: string,
  pagina: number,
  limite: number,
  fetcher: Fetcher,
  signal?: AbortSignal,
): Promise<[Response, Response]> {
  const queryLista = new URLSearchParams(query);
  queryLista.set("pagina", String(pagina));
  queryLista.set("limite", String(limite));
  return Promise.all([
    fetcher(`/api/mantenciones/resumen${query ? `?${query}` : ""}`, { cache: "no-store", signal }),
    fetcher(`/api/mantenciones?${queryLista.toString()}`, { cache: "no-store", signal }),
  ]);
}

/** Opciones del panel, independientes de filtros y paginación. */
export function cargarOpcionesMantenciones(fetcher: Fetcher, signal?: AbortSignal): Promise<[Response, Response]> {
  return Promise.all([
    fetcher("/api/mantenciones/categorias", { cache: "no-store", signal }),
    fetcher("/api/laboratorios", { cache: "no-store", signal }),
  ]);
}
