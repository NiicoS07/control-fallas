import assert from "node:assert/strict";
import { test } from "node:test";
import {
  distribuirMantencionesProgramadas,
  ESTADO_FILTRO_PROGRAMADAS_DEFAULT,
} from "../src/lib/mantenciones/programadas-lista";

const filas = [
  { id: 1, estado: "PENDIENTE" },
  { id: 2, estado: "EN_REVISION" },
  { id: 3, estado: "CERRADO" },
  { id: 4, estado: "CANCELADO" },
  { id: 5, estado: "REPARADO" },
];

test("la lista entra con el filtro Todos y separa cerradas al final", () => {
  assert.equal(ESTADO_FILTRO_PROGRAMADAS_DEFAULT, "todos");
  const resultado = distribuirMantencionesProgramadas(filas, ESTADO_FILTRO_PROGRAMADAS_DEFAULT);
  assert.deepEqual(resultado.visibles.map((fila) => fila.id), [1, 2, 5]);
  assert.deepEqual(resultado.cerradas.map((fila) => fila.id), [3, 4]);
  assert.equal(resultado.contraerCerradas, true);
});

test("los filtros explícitos de estado cerrado muestran resultados sin colapsar", () => {
  for (const estado of ["CERRADO", "CANCELADO"]) {
    const resultado = distribuirMantencionesProgramadas(filas, estado);
    assert.deepEqual(resultado.visibles.map((fila) => fila.estado), [estado]);
    assert.deepEqual(resultado.cerradas, []);
    assert.equal(resultado.contraerCerradas, false);
  }
});

test("el filtro Abiertas no incluye estados terminales", () => {
  const resultado = distribuirMantencionesProgramadas(filas, "abiertas");
  assert.deepEqual(resultado.visibles.map((fila) => fila.id), [1, 2, 5]);
  assert.deepEqual(resultado.cerradas, []);
  assert.equal(resultado.contraerCerradas, false);
});
