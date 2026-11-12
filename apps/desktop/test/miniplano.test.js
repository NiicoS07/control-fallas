import assert from "node:assert/strict";
import { test } from "node:test";
import { derivarUbicacionEquipo, parsearLayoutMiniPlano, estadoCeldaMiniPlano, estadoTicketCeldaMiniPlano, tonoTicketMiniPlano, clasesEstadoCeldaMiniPlano, calcularTamanoCeldaMiniPlano } from "../src/renderer/lib/miniplano";

test("normaliza layout y deriva fila/posición desde base uno", () => {
  const layout = parsearLayoutMiniPlano([[{ type: "PASILLO" }, { type: "ESTUDIANTE", equipoId: 12 }]]);
  assert.equal(layout[0][1].equipoId, 12);
  assert.deepEqual(derivarUbicacionEquipo(layout, 12), { fila: 1, posicion: 2 });
  assert.equal(derivarUbicacionEquipo(layout, 99), null);
});

test("solo FALLA usa tono peligro y estado de marca consistente", () => {
  assert.equal(tonoTicketMiniPlano("SOLICITUD"), "primario");
  assert.equal(tonoTicketMiniPlano("FALLA"), "peligro");
  assert.equal(estadoCeldaMiniPlano({ marked: true, marcaPrimaria: true }), "informacion");
  assert.equal(estadoCeldaMiniPlano({ marked: true }), "falla");
});

test("resaltado de ticket reserva rojo para equipos afectados por FALLA", () => {
  assert.equal(estadoTicketCeldaMiniPlano("FALLA", true), "falla");
  assert.match(clasesEstadoCeldaMiniPlano(estadoTicketCeldaMiniPlano("FALLA", true)), /red-50/);
  assert.equal(estadoTicketCeldaMiniPlano("SOLICITUD", true), "informacion");
  assert.match(clasesEstadoCeldaMiniPlano(estadoTicketCeldaMiniPlano("SOLICITUD", true)), /blue-50/);
  assert.equal(estadoTicketCeldaMiniPlano("MANTENCION", true), "informacion");
  assert.match(clasesEstadoCeldaMiniPlano(estadoTicketCeldaMiniPlano("MANTENCION", true)), /blue-50/);
  assert.equal(estadoTicketCeldaMiniPlano("FALLA", false), "neutral");
  assert.equal(estadoTicketCeldaMiniPlano("FALLA", false, true), "seleccionado");
  assert.match(clasesEstadoCeldaMiniPlano(estadoTicketCeldaMiniPlano("FALLA", false, true)), /blue-50/);
  assert.match(clasesEstadoCeldaMiniPlano("neutral"), /bg-white/);
});

test("calcula tamaños mini, medio y grande y navega el helper de tipo sin alterar el layout", () => {
  assert.equal(calcularTamanoCeldaMiniPlano("mini", 4), 30);
  assert.ok(calcularTamanoCeldaMiniPlano("medio", 4) >= 48);
  assert.ok(calcularTamanoCeldaMiniPlano("grande", 4) >= 60);
  assert.equal(tonoTicketMiniPlano("falla"), "peligro");
});
