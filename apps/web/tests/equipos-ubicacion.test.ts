import assert from "node:assert/strict";
import test from "node:test";
import {
  SIN_FILTRO_UBICACION,
  SIN_UBICACION,
  cambiarPiso,
  coincideUbicacion,
  etiquetaSala,
  hayFiltroUbicacion,
  salasDisponibles,
  type PisoUbicacion,
} from "../src/lib/equipos/ubicacion";

const pisos: PisoUbicacion[] = [
  {
    id: 4,
    nombre: "Piso 4 - Laboratorio",
    laboratorios: [
      { id: 401, nombre: "Laboratorio 401", numero: "401" },
      { id: 402, nombre: "Laboratorio", numero: "402" },
    ],
  },
  { id: 5, nombre: "Piso 5 - Laboratorio", laboratorios: [{ id: 501, nombre: "Laboratorio 501", numero: "501" }] },
];

const enLab = (id: number) => ({ laboratorio: { id } });
const sinLab = { laboratorio: null };

test("sin filtro todo coincide, incluso un equipo sin ubicación", () => {
  assert.equal(hayFiltroUbicacion(SIN_FILTRO_UBICACION), false);
  assert.equal(coincideUbicacion(enLab(401), SIN_FILTRO_UBICACION, pisos), true);
  assert.equal(coincideUbicacion(sinLab, SIN_FILTRO_UBICACION, pisos), true);
});

test("filtrar por piso deja los equipos de sus salas y excluye los demás", () => {
  const filtro = { piso: "4", sala: "" };
  assert.equal(hayFiltroUbicacion(filtro), true);
  assert.equal(coincideUbicacion(enLab(401), filtro, pisos), true);
  assert.equal(coincideUbicacion(enLab(402), filtro, pisos), true);
  assert.equal(coincideUbicacion(enLab(501), filtro, pisos), false);
  assert.equal(coincideUbicacion(sinLab, filtro, pisos), false);
});

test("filtrar por sala deja solo esa sala", () => {
  const filtro = { piso: "", sala: "402" };
  assert.equal(coincideUbicacion(enLab(402), filtro, pisos), true);
  assert.equal(coincideUbicacion(enLab(401), filtro, pisos), false);
  assert.equal(coincideUbicacion(sinLab, filtro, pisos), false);
});

test("Sin ubicación trae solo los equipos sin laboratorio", () => {
  const filtro = { piso: "", sala: SIN_UBICACION };
  assert.equal(coincideUbicacion(sinLab, filtro, pisos), true);
  assert.equal(coincideUbicacion(enLab(401), filtro, pisos), false);
});

test("las salas ofrecidas se acotan al piso elegido", () => {
  assert.deepEqual(salasDisponibles(pisos, "5").map((sala) => sala.id), [501]);
  assert.deepEqual(salasDisponibles(pisos, "").map((sala) => sala.id), [401, 402, 501]);
});

test("cambiar de piso descarta una sala que ya no le pertenece", () => {
  assert.deepEqual(cambiarPiso({ piso: "4", sala: "401" }, "5", pisos), { piso: "5", sala: "" });
  assert.deepEqual(cambiarPiso({ piso: "4", sala: "401" }, "4", pisos), { piso: "4", sala: "401" });
  assert.deepEqual(cambiarPiso({ piso: "", sala: "401" }, "", pisos), { piso: "", sala: "401" });
  assert.deepEqual(cambiarPiso({ piso: "4", sala: SIN_UBICACION }, "5", pisos), { piso: "5", sala: SIN_UBICACION });
});

test("la etiqueta de sala no repite el número", () => {
  assert.equal(etiquetaSala(pisos[0].laboratorios[0]), "Laboratorio 401");
  assert.equal(etiquetaSala(pisos[0].laboratorios[1]), "Laboratorio 402");
  assert.equal(etiquetaSala({ id: 1, nombre: "Sala común" }), "Sala común");
});
