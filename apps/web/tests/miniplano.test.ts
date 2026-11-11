import test from "node:test";
import assert from "node:assert/strict";
import { alternarSeleccion, derivarUbicacionEquipo, etiquetaCortaEquipo, invertirSeleccion, parsearLayoutMiniPlano, seleccionarTodos } from "../src/lib/miniplano";

const layout = [[{ type: "PASILLO" }, { type: "ESTUDIANTE", equipoId: 11 }], [{ type: "DOCENTE", equipo: { id: 22 } }]];
test("normaliza layout y deriva fila/posición con índice humano", () => {
  assert.equal(parsearLayoutMiniPlano(layout)[0][0].type, "PASILLO");
  assert.deepEqual(derivarUbicacionEquipo(layout, 11), { fila: 1, posicion: 2 });
  assert.deepEqual(derivarUbicacionEquipo(layout, 22), { fila: 2, posicion: 1 });
  assert.equal(derivarUbicacionEquipo(layout, 99), null);
  assert.deepEqual(parsearLayoutMiniPlano(null), []);
});
test("selección uno, varios, todos e invertir", () => {
  assert.deepEqual(alternarSeleccion([1], 2), [1, 2]);
  assert.deepEqual(alternarSeleccion([1, 2], 1), [2]);
  assert.deepEqual(seleccionarTodos([1, 1, 2]), [1, 2]);
  assert.deepEqual(invertirSeleccion([2], [1, 2, 3]), [1, 3]);
});
test("etiqueta corta conserva solo el sufijo del código y oculta IDs", () => {
  assert.equal(etiquetaCortaEquipo("EQP-MVZTXXCY-98296A"), "296A");
  assert.equal(etiquetaCortaEquipo(null), "PC");
});
