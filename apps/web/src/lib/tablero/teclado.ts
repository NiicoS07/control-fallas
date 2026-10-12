/**
 * Mover una tarjeta entre columnas con las flechas (RF041).
 *
 * El `KeyboardSensor` de `@dnd-kit` corre el elemento 25 px por pulsación, que
 * para columnas de 240 px son diez pulsaciones por salto. Acá cada flecha salta
 * a la columna vecina completa.
 *
 * La geometría vive separada del componente porque es justo la parte que se
 * puede equivocar en silencio —y la que se puede probar sin navegador—. El
 * adaptador de `@dnd-kit` solo junta los rectángulos y llama a esto.
 */

export type RectColumna = {
  /** Índice de la columna en el tablero, de izquierda a derecha. */
  indice: number;
  /** Borde izquierdo y ancho, como los da el navegador. */
  left: number;
  width: number;
};

/**
 * Cuánto hay que correr la tarjeta para que quede centrada en la columna
 * vecina, o `null` si no hay vecina en esa dirección (ya está en el extremo) o
 * no hay columnas suficientes para decidir.
 *
 * La columna "actual" es la que tiene el centro más cerca del centro de la
 * tarjeta, y no la que la contiene: durante un arrastre la tarjeta puede estar
 * a medio camino entre dos, y así siempre hay una respuesta.
 */
export function desplazamientoVecina({
  xTarjeta,
  anchoTarjeta,
  columnas,
  paso,
}: {
  /** Borde izquierdo actual de la tarjeta. */
  xTarjeta: number;
  anchoTarjeta: number;
  columnas: RectColumna[];
  /** `1` hacia la derecha, `-1` hacia la izquierda. */
  paso: 1 | -1;
}): number | null {
  if (columnas.length < 2) return null;

  const centro = (columna: RectColumna) => columna.left + columna.width / 2;
  const centroTarjeta = xTarjeta + anchoTarjeta / 2;

  const actual = columnas.reduce((mejor, columna) =>
    Math.abs(centro(columna) - centroTarjeta) < Math.abs(centro(mejor) - centroTarjeta) ? columna : mejor,
  );
  const destino = columnas.find((columna) => columna.indice === actual.indice + paso);
  if (!destino) return null;
  return centro(destino) - centro(actual);
}
