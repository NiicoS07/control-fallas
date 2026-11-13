import assert from "node:assert/strict";
import { test } from "node:test";
import { getStatusMeta, partitionTickets, partitionTicketsByType } from "../src/renderer/lib/statusPresentation";

test("etiqueta estados y da color neutro a desconocidos", () => {
  assert.equal(getStatusMeta("EN_REVISION").label, "En revisión");
  assert.equal(getStatusMeta("NUEVO_ESTADO").label, "Nuevo estado");
  assert.match(getStatusMeta("NUEVO_ESTADO").badge, /gray/);
});

test("presenta CERRADO con una paleta pizarra neutra", () => {
  const cerrado = getStatusMeta("CERRADO");
  assert.match(cerrado.badge, /bg-slate-100/);
  assert.match(cerrado.badge, /text-slate-600/);
  assert.match(cerrado.badge, /border-slate-200/);
  assert.equal(cerrado.dot, "bg-slate-500");
  assert.doesNotMatch(cerrado.badge, /violet|purple|dark:/);
});

test("particiona tickets terminales", () => {
  const grupos = partitionTickets([{ estado: "PENDIENTE" }, { estado: "CERRADO" }, { estado: "REPARADO" }]);
  assert.deepEqual(grupos.open.map(t => t.estado), ["PENDIENTE"]);
  assert.deepEqual(grupos.closed.map(t => t.estado), ["CERRADO", "REPARADO"]);
});

test("REPARADO se presenta como Completado solo en solicitudes", () => {
  assert.equal(getStatusMeta("REPARADO", "SOLICITUD").label, "Completado");
  assert.equal(getStatusMeta("REPARADO", "FALLA").label, "Reparado");
});

test("particiona tickets por tipo y asume FALLA en tipos ausentes", () => {
  const groups = partitionTicketsByType([{ tipo: "SOLICITUD" }, { tipo: "MANTENCION" }, {}, { tipo: "FALLA" }]);
  assert.equal(groups.SOLICITUD.length, 1);
  assert.equal(groups.MANTENCION.length, 1);
  assert.equal(groups.FALLA.length, 2);
});
