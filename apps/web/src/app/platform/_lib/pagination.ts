/**
 * Si `page` quedo fuera de rango (atras/adelante del navegador, un enlace
 * guardado, o el total encogio desde la ultima carga), devuelve la ultima
 * pagina valida a la que el cliente deberia reubicarse. `null` cuando `page`
 * ya es valido (incluye el caso `total === 0`, que no es "fuera de rango"
 * sino "sin resultados").
 */
export function resolveOutOfRangePage(total: number, pageSize: number, page: number): number | null {
  const lastPage = Math.max(1, Math.ceil(total / pageSize));
  return total > 0 && page > lastPage ? lastPage : null;
}
