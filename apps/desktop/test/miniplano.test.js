import assert from "node:assert/strict";
import { test } from "node:test";
import { derivarUbicacionEquipo, parsearLayoutMiniPlano, estadoCeldaMiniPlano, tonoTicketMiniPlano } from "../src/renderer/lib/miniplano";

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
