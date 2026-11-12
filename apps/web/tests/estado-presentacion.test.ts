import assert from "node:assert/strict";
import { test } from "node:test";
import { colorEstado, etiquetaEstado } from "../src/lib/estados/presentacion";
import { partitionTickets } from "../src/lib/estados/presentacion";

test("muestra etiquetas claras y degrada estados desconocidos", () => {
  assert.equal(etiquetaEstado("EN_REVISION"), "En revisión");
  assert.equal(etiquetaEstado("NUEVO_ESTADO"), "Nuevo estado");
  assert.match(colorEstado("NUEVO_ESTADO"), /gray/);
});

test("presenta REPARADO como Completado solo para solicitudes", () => {
  assert.equal(etiquetaEstado("REPARADO", "SOLICITUD"), "Completado");
  assert.equal(etiquetaEstado("reparado", "solicitud"), "Completado");
  assert.equal(etiquetaEstado("REPARADO", "FALLA"), "Reparado");
  assert.equal(etiquetaEstado("REPARADO"), "Reparado");
});

test("particiona estados terminales sin alterar el orden", () => {
  const grupos = partitionTickets([{ estado: "CERRADO" }, { estado: "PENDIENTE" }, { estado: "REPARADO" }, { estado: "CANCELADO" }]);
  assert.deepEqual(grupos.open.map(t => t.estado), ["PENDIENTE"]);
  assert.deepEqual(grupos.closed.map(t => t.estado), ["CERRADO", "REPARADO", "CANCELADO"]);
});
