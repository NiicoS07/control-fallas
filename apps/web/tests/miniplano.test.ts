import test from "node:test";
import assert from "node:assert/strict";
import { agruparMarcasPorFila, alternarSeleccion, calcularTamanoCeldaMiniPlano, clasesEstadoCeldaMiniPlano, consumirMarcasEntrada, debeSerAlcanceCompleto, derivarUbicacionEquipo, duracionMarcaActiva, duracionMarcaReducida, equipoActivoMiniPlano, estadoCeldaMiniPlano, etiquetaCortaEquipo, idsEquiposAfectadosTicket, invertirSeleccion, leyendaMiniPlano, parseEquipoQueryParam, parseMarcaQueryParam, parsearLayoutMiniPlano, resolverEstadoUbicacionEquipo, seleccionarTodos, tonoTicketMiniPlano, transicionarMarcaLlegada, validarAlcanceConEquipos } from "../src/lib/miniplano";
import { contrastRatio, readableTextOn } from "@control-fallas/shared";
import {
  coloresSwitchDeshabilitado,
  debeDeshabilitarAlcanceProgramado,
  resolverColoresSwitchDeshabilitado,
} from "../src/lib/switch-segmentado";

const layout = [[{ type: "PASILLO" }, { type: "ESTUDIANTE", equipoId: 11 }], [{ type: "DOCENTE", equipo: { id: 22 } }]];
test("normaliza layout y deriva fila/posición con índice humano", () => {
  assert.equal(parsearLayoutMiniPlano(layout)[0][0].type, "PASILLO");
  assert.deepEqual(derivarUbicacionEquipo(layout, 11), { fila: 1, posicion: 2 });
  assert.deepEqual(derivarUbicacionEquipo(layout, 22), { fila: 2, posicion: 1 });
  assert.equal(derivarUbicacionEquipo(layout, 99), null);
  assert.deepEqual(parsearLayoutMiniPlano(null), []);
});
test("selección uno, varios, todos e invertir", () => {
  assert.deepEqual(alternarSeleccion([1], 2), [1, 2]);
  assert.deepEqual(alternarSeleccion([1, 2], 1), [2]);
  assert.deepEqual(seleccionarTodos([1, 1, 2]), [1, 2]);
  assert.deepEqual(invertirSeleccion([2], [1, 2, 3]), [1, 3]);
});
test("detecta alcance completo solo al cubrir todos los equipos disponibles", () => {
  assert.equal(debeSerAlcanceCompleto([], []), false);
  assert.equal(debeSerAlcanceCompleto([], [1, 2]), false);
  assert.equal(debeSerAlcanceCompleto([1], [1, 2]), false);
  assert.equal(debeSerAlcanceCompleto([1, 2], [1, 2]), true);
  assert.equal(debeSerAlcanceCompleto([1, 1, 2, 2], [1, 2, 2]), true);
  assert.equal(debeSerAlcanceCompleto([1, 99], [1, 2]), false);
  assert.equal(debeSerAlcanceCompleto([1, 2, 99], [1, 2]), true);
});
test("etiqueta corta conserva solo el sufijo del código y oculta IDs", () => {
  assert.equal(etiquetaCortaEquipo("EQP-MVZTXXCY-98296A"), "296A");
  assert.equal(etiquetaCortaEquipo(null), "PC");
});
test("estado de ubicación considera baja, laboratorio, plano y ranura", () => {
  assert.equal(resolverEstadoUbicacionEquipo({ equipoId: 11, estadoOperativo: "DADO_BAJA", layoutJson: layout }), "dado-baja");
  assert.equal(resolverEstadoUbicacionEquipo({ equipoId: 11 }), "sin-laboratorio");
  assert.equal(resolverEstadoUbicacionEquipo({ equipoId: 11, laboratorioId: 5, layoutJson: [] }), "sin-plano");
  assert.equal(resolverEstadoUbicacionEquipo({ equipoId: 99, laboratorioId: 5, layoutJson: layout }), "sin-ubicar");
  assert.equal(resolverEstadoUbicacionEquipo({ equipoId: 11, laboratorioId: 5, layoutJson: layout }), "ubicado");
});
test("tamaños mini/medio y query param equipo", () => {
  assert.equal(calcularTamanoCeldaMiniPlano("mini", 9), 30);
  assert.equal(calcularTamanoCeldaMiniPlano("mini", 9, true), 25);
  assert.equal(calcularTamanoCeldaMiniPlano("medio", 9), 54);
  assert.ok(calcularTamanoCeldaMiniPlano("medio", 20) >= 48);
  assert.equal(calcularTamanoCeldaMiniPlano("grande", 8), 68);
  assert.ok(calcularTamanoCeldaMiniPlano("grande", 20) >= 60);
  assert.equal(parseEquipoQueryParam("593"), 593);
  assert.equal(parseEquipoQueryParam(null), null);
  assert.equal(parseEquipoQueryParam("-1"), null);
  assert.equal(parseEquipoQueryParam("abc"), null);
});
test("switch disabled mezcla el primario con su superficie y conserva contraste AA", () => {
  for (const primary of ["#A31427", "#1D3A6B", "#F4C300", "#FFFFFF"]) {
    for (const dark of [false, true]) {
      const colors = coloresSwitchDeshabilitado(primary, dark);
      assert.ok(colors);
      assert.ok(contrastRatio(colors.texto, colors.fondo) >= 4.5, `${primary} oscuro=${dark}: ${colors.texto} sobre ${colors.fondo}`);
      assert.notEqual(colors.fondo, primary);
    }
  }
});
test("switch disabled resuelve fallback oscuro/claro con contraste AA", () => {
  const claro = resolverColoresSwitchDeshabilitado("", false);
  const oscuro = resolverColoresSwitchDeshabilitado("", true);
  assert.equal(claro.fondo, "#8997b0");
  assert.equal(oscuro.fondo, "#1b2943");
  assert.ok(contrastRatio(claro.texto, claro.fondo) >= 4.5);
  assert.ok(contrastRatio(oscuro.texto, oscuro.fondo) >= 4.5);
});
test("alcance programado se habilita solo al elegir laboratorio y sin guardar/origen", () => {
  assert.equal(debeDeshabilitarAlcanceProgramado(false, null, false), true);
  assert.equal(debeDeshabilitarAlcanceProgramado(true, "solicitud-1", false), true);
  assert.equal(debeDeshabilitarAlcanceProgramado(true, null, true), true);
  assert.equal(debeDeshabilitarAlcanceProgramado(true, null, false), false);
});
test("alcance total no exige selección y alcance parcial exige un equipo válido", () => {
  assert.equal(validarAlcanceConEquipos(true, []), true);
  assert.equal(validarAlcanceConEquipos(false, []), false);
  assert.equal(validarAlcanceConEquipos(false, [0]), false);
  assert.equal(validarAlcanceConEquipos(false, [593]), true);
});
test("mapea IDs afectados del ticket, evita duplicados y descarta IDs inválidos", () => {
  assert.deepEqual(idsEquiposAfectadosTicket([
    { equipoId: 41, equipo: { id: 41 } },
    { equipoId: 42 },
    { equipoId: 42 },
    { equipoId: 0 },
  ]), [41, 42]);
});
test("consume equipo(s) de la URL y conserva filtros al reemplazarla", () => {
  let replaced = "";
  let replacementState: unknown;
  const ids = consumirMarcasEntrada("https://example.test/laboratorios/1?filtro=pc&equipos=1,2,2&equipo=3&marca=falla#plano", {
    state: { nextRouter: true },
    replaceState: (data, _unused, url) => { replacementState = data; replaced = String(url); },
  });
  assert.deepEqual(ids, { ids: [1, 2, 3], marca: "info" });
  assert.equal(replaced, "/laboratorios/1?filtro=pc#plano");
  assert.deepEqual(replacementState, { nextRouter: true });
});
test("flujo de llegada activa al aparecer la celda, hover conserva la marca y Escape la limpia", () => {
  let replaced = "";
  const entrada = consumirMarcasEntrada("https://example.test/laboratorios/279?equipos=592&marca=info", {
    state: null,
    replaceState: (_data, _unused, url) => { replaced = String(url); },
  });
  let estado = transicionarMarcaLlegada({ ids: [], activa: false, pulsando: false }, { tipo: "entrada", ids: entrada.ids });
  assert.deepEqual(estado, { ids: [592], activa: false, pulsando: false });
  assert.equal(replaced, "/laboratorios/279");

  estado = transicionarMarcaLlegada(estado, { tipo: "celda-lista" });
  assert.deepEqual(estado, { ids: [592], activa: true, pulsando: true });
  assert.deepEqual(transicionarMarcaLlegada(estado, { tipo: "hover" }), estado);
  estado = transicionarMarcaLlegada(estado, { tipo: "pulso-finalizado" });
  assert.deepEqual(estado, { ids: [592], activa: true, pulsando: false });
  assert.deepEqual(transicionarMarcaLlegada(estado, { tipo: "escape" }), { ids: [], activa: false, pulsando: false });
});
test("marca de llegada es azul única, acepta URLs antiguas y usa duración reducida", () => {
  assert.equal(parseMarcaQueryParam("falla"), "info");
  assert.equal(parseMarcaQueryParam(null), "info");
  assert.equal(tonoTicketMiniPlano("FALLA"), "primario");
  assert.equal(tonoTicketMiniPlano("SOLICITUD"), "primario");
  assert.equal(tonoTicketMiniPlano("MANTENCION"), "primario");
  assert.equal(duracionMarcaReducida(false), 2_200);
  assert.equal(duracionMarcaReducida(true), 3_000);
  assert.equal(duracionMarcaActiva(false), 6_000);
  assert.equal(duracionMarcaActiva(true), 3_000);
  assert.deepEqual(leyendaMiniPlano("mini"), []);
  assert.ok(leyendaMiniPlano("grande").some((item) => item.tipo === "proyector"));
  assert.deepEqual(leyendaMiniPlano("medio").map((item) => item.etiqueta), ["Equipo", "Proyector", "Puesto docente", "Pasillo (casilla tenue)", "Vacío", "Selección / equipo marcado"]);
  for (const primary of ["#1D3A6B", "#A31427", "#F4C300", "#FFFFFF"]) {
    assert.ok(contrastRatio(readableTextOn(primary), primary) >= 4.5);
  }
  assert.equal(equipoActivoMiniPlano({ id: 5, estadoOperativo: "ACTIVO", estadoTecnico: "OK" }), true);
  assert.equal(equipoActivoMiniPlano({ id: 5, estadoOperativo: "ACTIVO", estadoTecnico: "FALLA_REPORTADA" }), false);
});
test("las celdas seleccionadas resuelven el azul y prevalecen a los estilos neutros o activos", () => {
  const selected = estadoCeldaMiniPlano({ selected: true, activo: true });
  const selectedClasses = clasesEstadoCeldaMiniPlano(selected);
  assert.equal(selected, "seleccionado");
  assert.match(selectedClasses, /!bg-blue-50/);
  assert.match(selectedClasses, /!border-blue-300/);
  assert.match(selectedClasses, /!text-blue-700/);
  assert.equal(estadoCeldaMiniPlano({ selected: true, marked: true, marcaPrimaria: false, activo: true }), "seleccionado");
  assert.equal(estadoCeldaMiniPlano({ marked: true, activo: true }), "activo");
  assert.equal(estadoCeldaMiniPlano({ selected: false, activo: true }), "activo");
  assert.equal(estadoCeldaMiniPlano({}), "neutral");
});
test("agrupa equipos contiguos por fila y separa pasillos, huecos y equipos no marcados", () => {
  const groupedLayout = [[
    { type: "ESTUDIANTE", equipoId: 1 }, { type: "ESTUDIANTE", equipoId: 2 },
    { type: "PASILLO" }, { type: "ESTUDIANTE", equipoId: 3 },
    { type: "VACIO" }, { type: "ESTUDIANTE", equipoId: 4 },
  ], [{ type: "ESTUDIANTE", equipoId: 5 }]];
  assert.deepEqual(agruparMarcasPorFila(groupedLayout, [1, 2, 3, 4, 5]), [[1, 2, 3, 4, 5]]);
  assert.deepEqual(agruparMarcasPorFila(groupedLayout, [1, 5]), [[1], [5]]);
  assert.deepEqual(agruparMarcasPorFila(groupedLayout, [1, 2, 3]), [[1, 2], [3]]);
  assert.deepEqual(agruparMarcasPorFila(groupedLayout, [4, 5]), [[4], [5]]);
});
