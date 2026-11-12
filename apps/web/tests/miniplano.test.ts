import test from "node:test";
import assert from "node:assert/strict";
import { agruparMarcasPorFila, alternarSeleccion, calcularTamanoCeldaMiniPlano, consumirMarcasEntrada, derivarUbicacionEquipo, etiquetaCortaEquipo, idsEquiposAfectadosTicket, invertirSeleccion, parseEquipoQueryParam, parsearLayoutMiniPlano, resolverEstadoUbicacionEquipo, seleccionarTodos, validarAlcanceConEquipos } from "../src/lib/miniplano";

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
test("estado de ubicación considera baja, laboratorio, plano y ranura", () => {
  assert.equal(resolverEstadoUbicacionEquipo({ equipoId: 11, estadoOperativo: "DADO_BAJA", layoutJson: layout }), "dado-baja");
  assert.equal(resolverEstadoUbicacionEquipo({ equipoId: 11 }), "sin-laboratorio");
  assert.equal(resolverEstadoUbicacionEquipo({ equipoId: 11, laboratorioId: 5, layoutJson: [] }), "sin-plano");
  assert.equal(resolverEstadoUbicacionEquipo({ equipoId: 99, laboratorioId: 5, layoutJson: layout }), "sin-ubicar");
  assert.equal(resolverEstadoUbicacionEquipo({ equipoId: 11, laboratorioId: 5, layoutJson: layout }), "ubicado");
});
test("tamaños mini/medio y query param equipo", () => {
  assert.equal(calcularTamanoCeldaMiniPlano("mini", 9), 28);
  assert.equal(calcularTamanoCeldaMiniPlano("mini", 9, true), 23);
  assert.equal(calcularTamanoCeldaMiniPlano("medio", 9), 44);
  assert.ok(calcularTamanoCeldaMiniPlano("medio", 20) >= 38);
  assert.equal(parseEquipoQueryParam("593"), 593);
  assert.equal(parseEquipoQueryParam(null), null);
  assert.equal(parseEquipoQueryParam("-1"), null);
  assert.equal(parseEquipoQueryParam("abc"), null);
});
test("alcance total no exige selección y alcance parcial exige un equipo válido", () => {
  assert.equal(validarAlcanceConEquipos(true, []), true);
  assert.equal(validarAlcanceConEquipos(false, []), false);
  assert.equal(validarAlcanceConEquipos(false, [0]), false);
  assert.equal(validarAlcanceConEquipos(false, [593]), true);
});
test("mapea IDs afectados del ticket, evita duplicados y descarta IDs inválidos", () => {
  assert.deepEqual(idsEquiposAfectadosTicket([
    { equipoId: 41, equipo: { id: 41 } },
    { equipoId: 42 },
    { equipoId: 42 },
    { equipoId: 0 },
  ]), [41, 42]);
});
test("consume equipo(s) de la URL y conserva filtros al reemplazarla", () => {
  let replaced = "";
  let replacementState: unknown;
  const ids = consumirMarcasEntrada("https://example.test/laboratorios/1?filtro=pc&equipos=1,2,2&equipo=3#plano", {
    state: { nextRouter: true },
    replaceState: (data, _unused, url) => { replacementState = data; replaced = String(url); },
  });
  assert.deepEqual(ids, [1, 2, 3]);
  assert.equal(replaced, "/laboratorios/1?filtro=pc#plano");
  assert.deepEqual(replacementState, { nextRouter: true });
});
test("agrupa equipos contiguos por fila y separa pasillos, huecos y equipos no marcados", () => {
  const groupedLayout = [[
    { type: "ESTUDIANTE", equipoId: 1 }, { type: "ESTUDIANTE", equipoId: 2 },
    { type: "PASILLO" }, { type: "ESTUDIANTE", equipoId: 3 },
    { type: "VACIO" }, { type: "ESTUDIANTE", equipoId: 4 },
  ], [{ type: "ESTUDIANTE", equipoId: 5 }]];
  assert.deepEqual(agruparMarcasPorFila(groupedLayout, [1, 2, 3, 4, 5]), [[1, 2, 3, 4, 5]]);
  assert.deepEqual(agruparMarcasPorFila(groupedLayout, [1, 5]), [[1], [5]]);
  assert.deepEqual(agruparMarcasPorFila(groupedLayout, [1, 2, 3]), [[1, 2], [3]]);
  assert.deepEqual(agruparMarcasPorFila(groupedLayout, [4, 5]), [[4], [5]]);
});
