import assert from 'node:assert/strict';
import test from 'node:test';

import { desplazamientoVecina, type RectColumna } from '../src/lib/tablero/teclado';

/**
 * El salto de columna con las flechas (RF041, hallazgo 4 de la revisión fría:
 * las tarjetas anunciaban un arrastre con teclado que no existía).
 *
 * Son cinco columnas de 240 px pegadas, como las dibuja el tablero.
 */

const ANCHO = 240;
const COLUMNAS: RectColumna[] = [0, 1, 2, 3, 4].map((indice) => ({
  indice,
  left: indice * ANCHO,
  width: ANCHO,
}));

/** Borde izquierdo de una tarjeta centrada en la columna `indice`. */
const enColumna = (indice: number, anchoTarjeta = 200) =>
  indice * ANCHO + ANCHO / 2 - anchoTarjeta / 2;

test('una flecha salta la columna completa, no 25 px', () => {
  const desplazamiento = desplazamientoVecina({
    xTarjeta: enColumna(0),
    anchoTarjeta: 200,
    columnas: COLUMNAS,
    paso: 1,
  });
  assert.equal(desplazamiento, ANCHO);
});

test('hacia la izquierda el salto es el mismo pero negativo', () => {
  assert.equal(
    desplazamientoVecina({ xTarjeta: enColumna(3), anchoTarjeta: 200, columnas: COLUMNAS, paso: -1 }),
    -ANCHO,
  );
});

test('en el extremo no hay vecina y no se mueve', () => {
  assert.equal(
    desplazamientoVecina({ xTarjeta: enColumna(4), anchoTarjeta: 200, columnas: COLUMNAS, paso: 1 }),
    null,
  );
  assert.equal(
    desplazamientoVecina({ xTarjeta: enColumna(0), anchoTarjeta: 200, columnas: COLUMNAS, paso: -1 }),
    null,
  );
});

test('cuatro flechas seguidas recorren el tablero de punta a punta', () => {
  let x = enColumna(0);
  for (let salto = 0; salto < 4; salto += 1) {
    const desplazamiento = desplazamientoVecina({
      xTarjeta: x,
      anchoTarjeta: 200,
      columnas: COLUMNAS,
      paso: 1,
    });
    assert.notEqual(desplazamiento, null, `salto ${salto}`);
    x += desplazamiento!;
  }
  assert.equal(x, enColumna(4), 'termina centrada en la última columna');
  // Y una quinta no la saca del tablero.
  assert.equal(
    desplazamientoVecina({ xTarjeta: x, anchoTarjeta: 200, columnas: COLUMNAS, paso: 1 }),
    null,
  );
});

test('una tarjeta a medio camino entre dos columnas salta desde la mas cercana', () => {
  // Centro de la tarjeta en 260: más cerca del centro de la columna 1 (360)
  // que del de la 0 (120), así que la vecina derecha es la 2.
  const xTarjeta = 260 - 100;
  assert.equal(
    desplazamientoVecina({ xTarjeta, anchoTarjeta: 200, columnas: COLUMNAS, paso: 1 }),
    ANCHO,
    'salta de la 1 a la 2',
  );
});

test('con columnas de distinto ancho el salto centra en la vecina real', () => {
  // Una columna angosta en medio, como cuando el tablero se achica.
  const columnas: RectColumna[] = [
    { indice: 0, left: 0, width: 300 },
    { indice: 1, left: 300, width: 100 },
    { indice: 2, left: 400, width: 300 },
  ];
  // Centrada en la 0 (centro 150) → vecina 1 (centro 350).
  assert.equal(
    desplazamientoVecina({ xTarjeta: 150 - 50, anchoTarjeta: 100, columnas, paso: 1 }),
    200,
  );
  // Centrada en la 1 (centro 350) → vecina 2 (centro 550).
  assert.equal(
    desplazamientoVecina({ xTarjeta: 350 - 50, anchoTarjeta: 100, columnas, paso: 1 }),
    200,
  );
});

test('sin columnas suficientes no se mueve en vez de reventar', () => {
  for (const columnas of [[], [COLUMNAS[0]]]) {
    assert.equal(
      desplazamientoVecina({ xTarjeta: 0, anchoTarjeta: 200, columnas, paso: 1 }),
      null,
    );
  }
});

test('un ancho de tarjeta desconocido (0) no rompe la eleccion', () => {
  // `rect.initial` puede no estar todavía; el borde izquierdo de la tarjeta
  // igual cae dentro de su columna, así que la vecina sigue siendo la correcta.
  assert.equal(
    desplazamientoVecina({ xTarjeta: ANCHO + 20, anchoTarjeta: 0, columnas: COLUMNAS, paso: 1 }),
    ANCHO,
  );
});

test('las columnas pueden venir desordenadas: manda el indice, no la posicion en el arreglo', () => {
  const alReves = [...COLUMNAS].reverse();
  assert.equal(
    desplazamientoVecina({ xTarjeta: enColumna(1), anchoTarjeta: 200, columnas: alReves, paso: 1 }),
    ANCHO,
  );
});
