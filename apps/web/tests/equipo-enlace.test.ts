import assert from "node:assert/strict";
import test from "node:test";
import { hrefDetalleEquipo } from "../src/lib/equipo-enlace";

test("genera el detalle correcto de equipo según el área y descarta IDs inválidos", () => {
  assert.equal(hrefDetalleEquipo(42), "/equipos/detalle/42");
  assert.equal(hrefDetalleEquipo(42, true), "/admin/equipos/detalle/42");
  assert.equal(hrefDetalleEquipo(0), undefined);
  assert.equal(hrefDetalleEquipo(-1), undefined);
  assert.equal(hrefDetalleEquipo(1.5), undefined);
});
