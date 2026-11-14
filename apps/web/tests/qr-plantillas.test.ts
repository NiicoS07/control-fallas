import assert from "node:assert/strict";
import test from "node:test";
import { generarPdfQr } from "../src/lib/equipos/qr-pdf";
import { agruparYOrdenarEquipos, calcularGeometria, validarOpcionesQr, type EquipoQr } from "../src/lib/equipos/qr-hoja";

const equipo = (id: number, codigoQR: string, laboratorioId: number | null = 1): EquipoQr => ({
  id, codigoQR, tipo: { nombre: id === 3 ? "Monitor" : "PC" }, laboratorioId, aulaId: null,
  laboratorio: laboratorioId ? { id: laboratorioId, nombre: "Lab" } : null,
});

test("ordena por posición y deja al final los equipos sin slot", () => {
  const layout = [[{ equipoId: 1 }, { equipoId: 2 }]];
  const groups = agruparYOrdenarEquipos([equipo(2, "B"), equipo(3, "C", null), equipo(1, "A")],
    [{ id: 1, nombre: "Lab", layoutJson: layout }], { orden: "ubicacion", agrupar: true, tamano: "mediana", logo: false });
  assert.deepEqual(groups.map((group) => group.equipos.map((item) => item.id)), [[1, 2], [3]]);
  assert.equal(groups[1].nombre, "Sin ubicación");
});

test("agrupa aulas antes de equipos sin ubicación", () => {
  const items: EquipoQr[] = [
    { ...equipo(1, "A", null), aulaId: 7, aula: { id: 7, nombre: "Aula 7" } },
    equipo(2, "Z", null),
  ];
  const groups = agruparYOrdenarEquipos(items, [], { orden: "codigo", agrupar: true, tamano: "mediana", logo: false });
  assert.deepEqual(groups.map((group) => group.nombre), ["Aula 7", "Sin ubicación"]);
});

test("geometrías respetan las etiquetas por hoja y caben en A4", () => {
  assert.deepEqual(["grande", "mediana", "pequena"].map((size) => calcularGeometria(size as "grande" | "mediana" | "pequena").porHoja), [6, 12, 20]);
  for (const size of ["grande", "mediana", "pequena"] as const) {
    const geometry = calcularGeometria(size);
    assert.ok(geometry.margen + geometry.columnas * geometry.ancho + geometry.gapX * (geometry.columnas - 1) <= 210);
    assert.ok(31 + geometry.filas * geometry.alto + geometry.gapY * (geometry.filas - 1) <= 287);
  }
});

test("rechaza opciones desconocidas y aplica valores predeterminados", () => {
  assert.deepEqual(validarOpcionesQr({ equipoIds: [1] }), { orden: "ubicacion", agrupar: true, tamano: "mediana", logo: false });
  assert.equal(validarOpcionesQr({ equipoIds: [1], extra: true }), null);
  assert.equal(validarOpcionesQr({ equipoIds: [1], tamano: "extra" }), null);
});

test("genera PDF con páginas y grupos según tamaño y orden", async () => {
  const groups = agruparYOrdenarEquipos([equipo(1, "LAB-A"), equipo(2, "LAB-B"), equipo(3, "LIBRE", null)],
    [{ id: 1, nombre: "Laboratorio A", layoutJson: [[{ equipoId: 1 }, { equipoId: 2 }]] }],
    { orden: "ubicacion", agrupar: true, tamano: "grande", logo: false });
  const bytes = await generarPdfQr(groups, [{ id: 1, nombre: "Laboratorio A", layoutJson: [[{ equipoId: 1 }, { equipoId: 2 }]] }],
    { orden: "ubicacion", agrupar: true, tamano: "grande", logo: false });
  const pdf = new TextDecoder("latin1").decode(bytes);
  assert.equal((pdf.match(/\/Type \/Page\b/g) ?? []).length, 2);
  assert.ok(pdf.includes("Laboratorio A"));
  assert.ok(pdf.includes("Sin ubicación"));
});
