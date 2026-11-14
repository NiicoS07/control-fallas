import assert from "node:assert/strict";
import test from "node:test";
import {
  normalizarVistaEstadisticas,
  tipoDashboardDeVista,
} from "../src/lib/estadisticas/vista";

test("normaliza vista desconocida y vacía a fallas", () => {
  assert.equal(normalizarVistaEstadisticas(null, true), "fallas");
  assert.equal(normalizarVistaEstadisticas("otra", true), "fallas");
});

test("solicitudes está disponible para todos y mantenciones requiere permiso", () => {
  assert.equal(
    normalizarVistaEstadisticas("solicitudes", false),
    "solicitudes",
  );
  assert.equal(normalizarVistaEstadisticas("mantenciones", false), "fallas");
  assert.equal(
    normalizarVistaEstadisticas("mantenciones", true),
    "mantenciones",
  );
});

test("cada pestaña usa el tipo correspondiente del dashboard", () => {
  assert.equal(tipoDashboardDeVista("fallas"), "FALLA");
  assert.equal(tipoDashboardDeVista("solicitudes"), "SOLICITUD");
  assert.equal(tipoDashboardDeVista("mantenciones"), null);
});
