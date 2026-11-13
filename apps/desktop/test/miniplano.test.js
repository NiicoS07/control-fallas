import assert from "node:assert/strict";
import { test } from "node:test";
import { derivarUbicacionEquipo, parsearLayoutMiniPlano, estadoCeldaMiniPlano, estadoTicketCeldaMiniPlano, tonoTicketMiniPlano, clasesEstadoCeldaMiniPlano, calcularTamanoCeldaMiniPlano, alternarSeleccion } from "../src/renderer/lib/miniplano";

test("normaliza layout y deriva fila/posición desde base uno", () => {
  const layout = parsearLayoutMiniPlano([[{ type: "PASILLO" }, { type: "ESTUDIANTE", equipoId: 12 }]]);
  assert.equal(layout[0][1].equipoId, 12);
  assert.deepEqual(derivarUbicacionEquipo(layout, 12), { fila: 1, posicion: 2 });
  assert.equal(derivarUbicacionEquipo(layout, 99), null);
});

test("el tipo de ticket no altera el tono neutro de la marca", () => {
  assert.equal(tonoTicketMiniPlano("SOLICITUD"), "primario");
  assert.equal(tonoTicketMiniPlano("FALLA"), "primario");
  assert.equal(estadoCeldaMiniPlano({ marked: true, marcaPrimaria: true }), "informacion");
  assert.equal(estadoCeldaMiniPlano({ marked: true }), "informacion");
});

test("marcas de tickets de cualquier tipo usan el azul neutro", () => {
  assert.equal(estadoTicketCeldaMiniPlano("FALLA", true), "informacion");
  const falla = clasesEstadoCeldaMiniPlano(estadoTicketCeldaMiniPlano("FALLA", true));
  assert.match(falla, /blue-50/);
  assert.match(falla, /blue-300/);
  assert.match(falla, /blue-700/);
  assert.doesNotMatch(falla, /red-/);
  assert.equal(estadoTicketCeldaMiniPlano("SOLICITUD", true), "informacion");
  const solicitud = clasesEstadoCeldaMiniPlano(estadoTicketCeldaMiniPlano("SOLICITUD", true));
  assert.match(solicitud, /blue-50/);
  assert.match(solicitud, /blue-300/);
  assert.match(solicitud, /blue-700/);
  assert.equal(estadoTicketCeldaMiniPlano("MANTENCION", true), "informacion");
  assert.match(clasesEstadoCeldaMiniPlano(estadoTicketCeldaMiniPlano("MANTENCION", true)), /blue-50/);
  assert.equal(estadoTicketCeldaMiniPlano("FALLA", false), "neutral");
  assert.equal(estadoTicketCeldaMiniPlano("FALLA", false, true), "seleccionado");
  assert.match(clasesEstadoCeldaMiniPlano(estadoTicketCeldaMiniPlano("FALLA", false, true)), /blue-50/);
  const neutral = clasesEstadoCeldaMiniPlano("neutral");
  assert.match(neutral, /bg-white/);
  assert.match(neutral, /gray-400/);
  assert.doesNotMatch(neutral, /dark:/);
});

test("calcula tamaños mini, medio y grande y navega el helper de tipo sin alterar el layout", () => {
  assert.equal(calcularTamanoCeldaMiniPlano("mini", 4), 30);
  assert.ok(calcularTamanoCeldaMiniPlano("medio", 4) >= 38);
  assert.ok(calcularTamanoCeldaMiniPlano("medio", 4) <= 44);
  const twelveColumnsSize = calcularTamanoCeldaMiniPlano("medio", 12);
  assert.ok(twelveColumnsSize >= 30);
  assert.ok(twelveColumnsSize * 12 + 11 * 4 + 16 <= 480);
  assert.ok(calcularTamanoCeldaMiniPlano("grande", 4) >= 60);
  assert.equal(tonoTicketMiniPlano("falla"), "primario");
  assert.deepEqual(alternarSeleccion([1], 2), [1, 2]);
  assert.deepEqual(alternarSeleccion([1, 2], 1), [2]);
});
