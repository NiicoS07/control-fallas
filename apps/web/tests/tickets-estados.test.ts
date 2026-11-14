import assert from "node:assert/strict";
import { test } from "node:test";
import { esTicketAbierto, esTicketCerrado, partitionTickets } from "../src/lib/tickets/estados";

for (const tipo of ["FALLA", "SOLICITUD", "MANTENCION"]) {
  test(`${tipo}: reparado está abierto y solo cerrado/cancelado son terminales`, () => {
    const tickets = ["PENDIENTE", "EN_REVISION", "REPARADO", "CERRADO", "CANCELADO"]
      .map(estado => ({ tipo, estado }));
    const { open, closed } = partitionTickets(tickets);
    assert.deepEqual(open.map(ticket => ticket.estado), ["PENDIENTE", "EN_REVISION", "REPARADO"]);
    assert.deepEqual(closed.map(ticket => ticket.estado), ["CERRADO", "CANCELADO"]);
    assert.ok(open.every(ticket => esTicketAbierto(ticket.estado)));
    assert.ok(closed.every(ticket => esTicketCerrado(ticket.estado)));
  });
}

test("normaliza mayúsculas y conserva abiertos los estados desconocidos", () => {
  assert.equal(esTicketCerrado(" cerrado "), true);
  assert.equal(esTicketCerrado("cancelado"), true);
  assert.equal(esTicketAbierto("reparado"), true);
  assert.equal(esTicketAbierto("ESTADO_FUTURO"), true);
});

import { determinarEstadoTecnicoPorTickets, validarPuedeDarDeBaja } from "../src/lib/validaciones-equipo";

test("los items en revisión representan equipos en reparación", () => {
  assert.equal(determinarEstadoTecnicoPorTickets([{ estado: "EN_REVISION" }]), "EN_REPARACION");
});

test("la baja espera el cierre explícito aunque un item esté reparado", () => {
  assert.throws(() => validarPuedeDarDeBaja({
    estadoOperativo: "ACTIVO",
    ticketItems: [{ estado: "REPARADO", ticket: { estado: "EN_REVISION" } }],
  }), /Primero debe cerrar o cancelar/);
  assert.doesNotThrow(() => validarPuedeDarDeBaja({
    estadoOperativo: "ACTIVO",
    ticketItems: [{ estado: "REPARADO", ticket: { estado: "CERRADO" } }],
  }));
});
