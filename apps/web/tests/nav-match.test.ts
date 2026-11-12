import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  enlacesVisiblesPorRol,
  requiereDesplegable,
  rutaMasEspecifica,
} from "../src/app/components/nav-match";

const mantenciones = [
  "/mantenciones/programadas",
  "/mantenciones/programadas/nueva",
  "/mantenciones/nueva",
  "/mantenciones",
];

describe("rutaMasEspecifica", () => {
  it("selects only the most specific maintenance entry", () => {
    assert.equal(rutaMasEspecifica("/mantenciones/programadas", mantenciones), "/mantenciones/programadas");
    assert.equal(rutaMasEspecifica("/mantenciones/programadas/nueva", mantenciones), "/mantenciones/programadas/nueva");
    assert.equal(rutaMasEspecifica("/mantenciones/nueva", mantenciones), "/mantenciones/nueva");
    assert.equal(rutaMasEspecifica("/mantenciones", mantenciones), "/mantenciones");
  });

  it("keeps detail routes on their closest menu entry", () => {
    assert.equal(rutaMasEspecifica("/mantenciones/programadas/123", mantenciones), "/mantenciones/programadas");
    assert.equal(rutaMasEspecifica("/mantenciones/123", mantenciones), "/mantenciones");
  });

  it("does not confuse routes in other menus", () => {
    const rutas = [...mantenciones, "/equipos/por-ubicar", "/historial", "/historial-equipos", "/admin/laboratorios", "/admin/laboratorios/gestion"];
    assert.equal(rutaMasEspecifica("/equipos/por-ubicar", rutas), "/equipos/por-ubicar");
    assert.equal(rutaMasEspecifica("/historial-equipos", rutas), "/historial-equipos");
    assert.equal(rutaMasEspecifica("/admin/laboratorios/gestion/123", rutas), "/admin/laboratorios/gestion");
    assert.equal(rutaMasEspecifica("/tablero", rutas), null);
  });

  it("matches the root only exactly, without treating it as every route's prefix", () => {
    assert.equal(rutaMasEspecifica("/", ["/"]), "/");
    assert.equal(rutaMasEspecifica("/inicio", ["/"]), null);
  });

  it("activates only the new owner group for panel and detail routes", () => {
    const rutasDisponibles = [
      "/mantenciones/programadas",
      "/mantenciones/programadas/nueva",
      "/mantenciones/nueva",
      "/estadisticas",
      "/mantenciones",
    ];
    assert.equal(rutaMasEspecifica("/mantenciones", rutasDisponibles), "/mantenciones");
    assert.equal(rutaMasEspecifica("/mantenciones/123", rutasDisponibles), "/mantenciones");
    assert.equal(rutaMasEspecifica("/mantenciones/nueva", rutasDisponibles), "/mantenciones/nueva");
    assert.equal(rutaMasEspecifica("/mantenciones/programadas/123", rutasDisponibles), "/mantenciones/programadas");
  });

  it("filters grouped destinations by role and collapses when one remains", () => {
    const enlaces = [
      { href: "/equipos/por-ubicar", acceso: "mantenciones" as const },
      { href: "/estadisticas", acceso: "todos" as const },
      { href: "/mantenciones", acceso: "mantenciones" as const },
    ];
    assert.deepEqual(enlacesVisiblesPorRol(enlaces, "ADMIN"), enlaces);
    assert.deepEqual(enlacesVisiblesPorRol(enlaces, "SOPORTE_TECNICO"), enlaces);
    assert.deepEqual(enlacesVisiblesPorRol(enlaces, "DOCENTE"), [enlaces[1]]);
    assert.deepEqual(enlacesVisiblesPorRol(enlaces, "CREDENCIAL"), [enlaces[1]]);
    assert.equal(requiereDesplegable(enlacesVisiblesPorRol(enlaces, "DOCENTE").length), false);
    assert.equal(requiereDesplegable(enlacesVisiblesPorRol(enlaces, "SOPORTE_TECNICO").length), true);
  });
});
