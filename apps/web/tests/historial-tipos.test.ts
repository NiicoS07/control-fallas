import assert from "node:assert/strict";
import test from "node:test";
import { filtrarTicketsPorTipo } from "../src/lib/tickets/historial-tipos";

test("el historial filtra tickets por tipo sin alterar el conjunto original", () => {
  const tickets = [
    { id: 1, tipo: "FALLA" },
    { id: 2, tipo: "SOLICITUD" },
    { id: 3, tipo: "MANTENCION" },
    { id: 4, tipo: null },
  ];
  assert.deepEqual(filtrarTicketsPorTipo(tickets, "SOLICITUD").map(ticket => ticket.id), [2]);
  assert.deepEqual(filtrarTicketsPorTipo(tickets, "").map(ticket => ticket.id), [1, 2, 3, 4]);
});
