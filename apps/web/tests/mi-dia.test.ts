import test from "node:test";
import assert from "node:assert/strict";
import {
  contarIndicadores,
  ejecutarTomarTicket,
  leerPreferenciaMiDia,
  mantencionesPendientes,
  saludoPorHora,
  ticketsParaTomar,
  type TicketMiDia,
} from "../src/lib/inicio/mi-dia";

test("saludo por hora", () => {
  assert.equal(saludoPorHora(8), "Buenos días");
  assert.equal(saludoPorHora(14), "Buenas tardes");
  assert.equal(saludoPorHora(22), "Buenas noches");
});
test("ordena para tomar por prioridad y antigüedad", () => {
  const xs = [
    { prioridad: "MEDIA", fechaReporte: "2026-01-02" },
    { prioridad: "ALTA", fechaReporte: "2026-01-03" },
    { prioridad: "ALTA", fechaReporte: "2026-01-01" },
    { prioridad: "BAJA", fechaReporte: "2025-01-01" },
  ];
  assert.deepEqual(
    ticketsParaTomar(xs).map((x) => x.fechaReporte),
    ["2026-01-01", "2026-01-03", "2026-01-02"],
  );
});
test("cuenta abiertos propios y elegibles", () => {
  assert.deepEqual(
    contarIndicadores(
      [
        { prioridad: "ALTA", estado: "PENDIENTE", asignadoA: null },
        { prioridad: "BAJA", estado: "EN_REVISION", asignadoA: "u1" },
        { prioridad: "MEDIA", estado: "CERRADO", asignadoA: null },
      ],
      "u1",
    ),
    { paraTomar: 1, propios: 1 },
  );
});
test("mantenciones abiertas sin tomar o donde participa el soporte", () => {
  const xs = [
    { columna: "SIN_TOMAR", asignados: [] },
    { columna: "EN_CURSO", asignados: [{ usuarioId: "u1" }] },
    { columna: "EN_CURSO", asignados: [{ usuarioId: "u2" }] },
    { columna: "COMPLETAS", asignados: [] },
  ];
  assert.equal(mantencionesPendientes(xs, "u1").length, 2);
});
test("preferencia inválida y primera visita usan Mi día", () => {
  assert.equal(leerPreferenciaMiDia(null), "mi-dia");
  assert.equal(leerPreferenciaMiDia("otra"), "mi-dia");
  assert.equal(leerPreferenciaMiDia("mapa"), "mapa");
});

test("un 409 refresca y muestra quién tomó el ticket", async () => {
  let llamadasRefresco = 0;
  const resultado = await ejecutarTomarTicket(
    42,
    async () => ({ ok: false, status: 409 }),
    async () => {
      llamadasRefresco += 1;
      return [{ id: 42, asignadoANombre: "Alex" } as TicketMiDia];
    },
  );
  assert.equal(llamadasRefresco, 1);
  assert.deepEqual(resultado, {
    ok: false,
    mensaje: "Ya lo tomó Alex. La lista fue actualizada.",
  });
});

test("el éxito asigna el ticket y vuelve a cargar los datos", async () => {
  let llamadasRefresco = 0;
  const resultado = await ejecutarTomarTicket(
    42,
    async () => ({ ok: true, status: 200 }),
    async () => {
      llamadasRefresco += 1;
      return [];
    },
  );
  assert.equal(llamadasRefresco, 1);
  assert.deepEqual(resultado, { ok: true });
});

test("reparados propios cuentan abiertos, reparados sin asignar no son para tomar", () => {
  assert.deepEqual(contarIndicadores([
    { prioridad: "MEDIA", estado: "REPARADO", asignadoA: "u1" },
    { prioridad: "ALTA", estado: "REPARADO", asignadoA: null },
    { prioridad: "MEDIA", estado: "EN_REVISION", asignadoA: null },
    { prioridad: "BAJA", estado: "PENDIENTE", asignadoA: null },
    { prioridad: "ALTA", estado: "CANCELADO", asignadoA: "u1" },
  ], "u1"), { paraTomar: 1, propios: 1 });
});

test("mantenciones cerradas asignadas no permanecen en Mi día", () => {
  assert.deepEqual(mantencionesPendientes([
    { columna: "COMPLETAS", asignados: [{ usuarioId: "u1" }] },
    { columna: "CANCELADAS", asignados: [{ usuarioId: "u1" }] },
  ], "u1"), []);
});
