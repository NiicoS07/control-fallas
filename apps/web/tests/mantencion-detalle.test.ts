import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  idsEquiposResaltados,
  idsEquiposEnPlanoMantencion,
  seleccionarMantencionesRelacionadas,
} from "../src/lib/mantenciones/detalle";

describe("detalle de mantenciones", () => {
  it("resalta todos los equipos de la sala o solo el equipo del registro", () => {
    const equipos = [{ id: 4 }, { id: 5 }, { id: 6 }, { id: 5 }];
    assert.deepEqual(idsEquiposResaltados(null, equipos), [4, 5, 6]);
    assert.deepEqual(idsEquiposResaltados(5, equipos), [5]);
  });

  it("mapea los equipos de una mantención a los puestos que existen en el plano", () => {
    assert.deepEqual(
      idsEquiposEnPlanoMantencion([8, 3, 8, 99, 0], [{ equipoId: 3 }, { equipoId: 8 }, { equipoId: null }]),
      [8, 3],
    );
  });

  it("elige hasta cinco mantenciones del mismo equipo o sala y excluye la actual", () => {
    const registros = [
      {
        id: 10,
        equipoId: 4,
        laboratorioId: 2,
        fechaRealizacion: "2026-04-01T12:00:00Z",
      },
      {
        id: 11,
        equipoId: 4,
        laboratorioId: 2,
        fechaRealizacion: "2026-04-02T12:00:00Z",
      },
      {
        id: 12,
        equipoId: 7,
        laboratorioId: 2,
        fechaRealizacion: "2026-04-03T12:00:00Z",
      },
      {
        id: 13,
        equipoId: null,
        laboratorioId: 2,
        fechaRealizacion: "2026-04-04T12:00:00Z",
      },
      {
        id: 14,
        equipoId: 9,
        laboratorioId: 3,
        fechaRealizacion: "2026-04-05T12:00:00Z",
      },
      {
        id: 15,
        equipoId: 4,
        laboratorioId: 2,
        fechaRealizacion: "2026-04-06T12:00:00Z",
      },
      {
        id: 16,
        equipoId: 4,
        laboratorioId: 2,
        fechaRealizacion: "2026-04-07T12:00:00Z",
      },
      {
        id: 17,
        equipoId: 4,
        laboratorioId: 2,
        fechaRealizacion: "2026-04-08T12:00:00Z",
      },
      {
        id: 18,
        equipoId: 4,
        laboratorioId: 2,
        fechaRealizacion: "2026-04-09T12:00:00Z",
      },
      {
        id: 19,
        equipoId: 4,
        laboratorioId: 2,
        fechaRealizacion: "2026-04-10T12:00:00Z",
      },
    ];

    const delEquipo = seleccionarMantencionesRelacionadas(
      { id: 20, equipoId: 4, laboratorioId: 2 },
      registros,
    );
    assert.deepEqual(
      delEquipo.map(({ id }) => id),
      [19, 18, 17, 16, 15],
    );

    const deSala = seleccionarMantencionesRelacionadas(
      { id: 13, equipoId: null, laboratorioId: 2 },
      registros,
    );
    assert.deepEqual(
      deSala.map(({ id }) => id),
      [19, 18, 17, 16, 15],
    );
  });
});
