import assert from "node:assert/strict";
import test from "node:test";

import jsPDF from "jspdf";
import * as XLSX from "xlsx";

import { buildCsv } from "../src/lib/export/csv";
import {
  anchosXlsx,
  COLUMNAS_TICKETS,
  encabezados,
  filasParaCsv,
  filasParaXlsx,
  type TicketExport,
} from "../src/lib/export/columns";
import {
  elegirAssetLogoPdf,
  resolverLogoParaPdf,
} from "../src/lib/reportTemplates/logoPdf";
import { generarPdfConPlantilla } from "../src/lib/reportTemplates/pdfPlantilla";
import { columnasEfectivasTickets } from "../src/lib/reportTemplates/servicio";
import {
  LARGO_MAXIMO_ENCABEZADO,
  LARGO_MAXIMO_PIE,
  LARGO_MAXIMO_TITULO,
} from "../src/lib/reportTemplates/tipos";
import { hojaXlsxConPlantilla } from "../src/lib/reportTemplates/xlsxPlantilla";

const TICKETS: TicketExport[] = [
  {
    id: 1,
    titulo: "Proyector no enciende",
    estado: "PENDIENTE",
    prioridad: "ALTA",
    comentarios: [],
  },
  {
    id: 2,
    titulo: "PC con virus",
    estado: "EN_REVISION",
    prioridad: "MEDIA",
    comentarios: [],
  },
];

/**
 * RF045: el export respeta las columnas y su orden en CSV y XLSX, tanto
 * cuando hay plantilla como cuando no hay ninguna (el default no cambió).
 */

test("CSV: con plantilla, las columnas salen en el orden guardado, no en el del catalogo", () => {
  const columnas = columnasEfectivasTickets({ columnas: ["estado", "id"] });
  const csv = buildCsv(encabezados(columnas), filasParaCsv(columnas, TICKETS));
  const [cabecera, primeraFila] = csv.replace(/^﻿/, "").split("\r\n");
  assert.equal(cabecera, "Estado;ID Ticket");
  // El export muestra el estado legible, no el código (etiquetaEstado).
  assert.equal(primeraFila, "Pendiente;1");
});

test("XLSX: con plantilla, las columnas y sus anchos salen en el orden guardado", () => {
  const columnas = columnasEfectivasTickets({
    columnas: ["prioridad", "titulo"],
  });
  const data = filasParaXlsx(columnas, TICKETS);
  const ws = XLSX.utils.json_to_sheet(data, { header: encabezados(columnas) });
  ws["!cols"] = anchosXlsx(columnas);
  assert.equal(ws["!cols"]?.length, 2);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Tickets");
  const buffer = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });

  const leido = XLSX.read(buffer, { type: "buffer" });
  const filas = XLSX.utils.sheet_to_json<string[]>(
    leido.Sheets[leido.SheetNames[0]],
    { header: 1 },
  );
  assert.deepEqual(filas[0], ["Prioridad", "Título"]);
  assert.deepEqual(filas[1], ["Alta", "Proyector no enciende"]);
});

test("XLSX con plantilla: titulo y encabezado arriba de la tabla, que sigue siendo filtrable", () => {
  const columnas = columnasEfectivasTickets({ columnas: ["id", "estado"] });
  const ws = hojaXlsxConPlantilla(columnas, TICKETS, {
    titulo: "Reporte oficial",
    encabezadoTexto: "Depto. Informatica",
  });

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Tickets");
  const buffer = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });
  const leido = XLSX.read(buffer, { type: "buffer" });
  const hoja = leido.Sheets[leido.SheetNames[0]];
  const filas = XLSX.utils.sheet_to_json<string[]>(hoja, { header: 1 });

  // Fila 1: título. Fila 2: encabezado. Fila 3: en blanco. Fila 4: la tabla real.
  assert.deepEqual(filas[0], ["Reporte oficial"]);
  assert.deepEqual(filas[1], ["Depto. Informatica"]);
  assert.deepEqual(filas[2], []);
  assert.deepEqual(filas[3], ["ID Ticket", "Estado"]);
  assert.deepEqual(filas[4], [1, "Pendiente"]);
  assert.deepEqual(filas[5], [2, "En revisión"]);

  // El autofiltro apunta solo a la tabla (fila 4 a la 6), no a las filas de arriba.
  assert.equal(hoja["!autofilter"]?.ref, "A4:B6");
});

test("XLSX con plantilla sin encabezado: solo el titulo arriba, una fila menos", () => {
  const columnas = columnasEfectivasTickets({ columnas: ["id"] });
  const ws = hojaXlsxConPlantilla(columnas, TICKETS, {
    titulo: "Solo titulo",
    encabezadoTexto: null,
  });
  const filas = XLSX.utils.sheet_to_json<string[]>(ws, { header: 1 });
  assert.deepEqual(filas[0], ["Solo titulo"]);
  assert.deepEqual(filas[1], []);
  assert.deepEqual(filas[2], ["ID Ticket"]);
  assert.equal(ws["!autofilter"]?.ref, "A3:A5");
});

test("sin plantilla, las columnas efectivas son identicas al catalogo completo (comportamiento sin cambios)", () => {
  const columnas = columnasEfectivasTickets(null);
  assert.deepEqual(encabezados(columnas), encabezados(COLUMNAS_TICKETS));
  assert.deepEqual(
    filasParaCsv(columnas, TICKETS),
    filasParaCsv(COLUMNAS_TICKETS, TICKETS),
  );
});

test("la exportación de solicitudes omite prioridad aun cuando la plantilla la incluye", () => {
  const columnas = columnasEfectivasTickets(
    { columnas: ["prioridad", "estado", "id"] },
    "SOLICITUD",
  );
  assert.deepEqual(
    columnas.map((columna) => columna.key),
    ["estado", "id"],
  );
  const solicitud: TicketExport = {
    id: 3,
    tipo: "SOLICITUD",
    estado: "REPARADO",
    prioridad: "ALTA",
  };
  assert.deepEqual(filasParaCsv(columnas, [solicitud]), [["Completado", 3]]);
});

test("la exportación de fallas conserva prioridad y el catálogo actual", () => {
  const columnas = columnasEfectivasTickets(null, "FALLA");
  assert.ok(columnas.some((columna) => columna.key === "prioridad"));
});

test("PDF con plantilla: solo aparecen las columnas elegidas, en su orden", () => {
  const columnas = columnasEfectivasTickets({ columnas: ["id", "estado"] });
  const buffer = generarPdfConPlantilla({
    titulo: "Reporte de prueba",
    encabezadoTexto: null,
    pieTexto: "Pie de prueba",
    orientacion: "VERTICAL",
    columnas,
    filas: TICKETS,
    totalLabel: "Total de tickets: 2",
    colorPrimario: "#1D3A6B",
    logo: null,
  });

  assert.ok(buffer.subarray(0, 5).toString("latin1") === "%PDF-");
  const texto = buffer.toString("latin1");
  assert.ok(texto.includes("ID Ticket"));
  assert.ok(texto.includes("Estado"));
  // "Prioridad" no se eligio para esta plantilla: no debe aparecer como encabezado de columna.
  assert.ok(!texto.includes("Prioridad"));
  assert.ok(texto.includes("Pie de prueba"));
  // ASCII sin tilde para no depender de como jsPDF codifica la 'á'.
  assert.ok(texto.includes("gina 1 de 1"));
});

/**
 * Frase realista repetida y recortada al largo maximo sin cortar una palabra
 * a la mitad: un relleno sin espacios (ej. 'T'.repeat(120)) no es un caso
 * util para probar el envoltorio, porque `splitTextToSize` envuelve en
 * espacios, no a mitad de palabra.
 *
 * `etiqueta` arranca cada frase para que el texto de titulo/encabezado/pie
 * nunca sea substring uno de otro: los tres se construyen repitiendo la
 * misma receta, y sin una palabra que los distinga un texto mas corto queda
 * contenido literalmente dentro de uno mas largo, lo que arruinaria la
 * verificacion de que cada uno se dibuja envuelto (no de un tiron).
 */
function textoAlLargoMaximo(etiqueta: string, maxLargo: number): string {
  const frase = `${etiqueta} departamento de informatica sede santiago sur reporte institucional `;
  let texto = "";
  while (texto.length + frase.length <= maxLargo) texto += frase;
  const restante = maxLargo - texto.length;
  if (restante > 0) {
    const sobrante = frase.slice(0, restante);
    const ultimoEspacio = sobrante.lastIndexOf(" ");
    texto += ultimoEspacio > 0 ? sobrante.slice(0, ultimoEspacio) : "";
  }
  return texto.trim();
}

test("PDF: titulo, encabezado y pie al largo maximo se envuelven dentro del ancho util (hallazgo 1 de la revision fria)", () => {
  const columnas = columnasEfectivasTickets({ columnas: ["id"] });
  const titulo = textoAlLargoMaximo("TITULO", LARGO_MAXIMO_TITULO);
  const encabezadoTexto = textoAlLargoMaximo(
    "ENCABEZADO",
    LARGO_MAXIMO_ENCABEZADO,
  );
  const pieTexto = textoAlLargoMaximo("PIE", LARGO_MAXIMO_PIE);

  // Sin envolver, ninguno de los tres entraria en un ancho de pagina A4
  // vertical (180mm de margen a margen): es lo que medio la revision.
  const medidor = new jsPDF();
  medidor.setFont("helvetica", "bold");
  medidor.setFontSize(18);
  assert.ok(
    medidor.getTextWidth(titulo) > 180,
    "el titulo al maximo tiene que necesitar mas de una linea",
  );
  medidor.setFont("helvetica", "normal");
  medidor.setFontSize(8);
  assert.ok(
    medidor.getTextWidth(pieTexto) > 180,
    "el pie al maximo tiene que necesitar mas de una linea",
  );

  const buffer = generarPdfConPlantilla({
    titulo,
    encabezadoTexto,
    pieTexto,
    orientacion: "VERTICAL",
    columnas,
    filas: TICKETS,
    totalLabel: "Total de tickets: 2",
    colorPrimario: "#1D3A6B",
    logo: null,
  });
  const texto = buffer.toString("latin1");

  // El titulo y el pie completos (120 y 300 caracteres) no pueden aparecer
  // como una sola cadena dibujada: si el PDF los partio en varias lineas
  // (que es lo que se arreglo), ninguna de esas lineas individuales llega a
  // medir los 120/300 caracteres originales.
  assert.ok(
    !texto.includes(titulo),
    "el titulo completo no debe quedar como una sola linea dibujada",
  );
  assert.ok(
    !texto.includes(pieTexto),
    "el pie completo no debe quedar como una sola linea dibujada",
  );

  // Cada linea que `splitTextToSize` habria producido con el mismo ancho que
  // usa el generador mide, con `getTextWidth`, menos que ese ancho — y esas
  // lineas son justamente las que terminan impresas en el PDF.
  const anchoTitulo = 210 - 2 * 15 - 2 * 18; // pageWidth - 2*margin - 2*reservaLateral (sin logo: 18), igual que pdfPlantilla.ts
  medidor.setFont("helvetica", "bold");
  medidor.setFontSize(18);
  const lineasTitulo = medidor.splitTextToSize(titulo, anchoTitulo) as string[];
  assert.ok(lineasTitulo.length > 1);
  for (const linea of lineasTitulo) {
    assert.ok(medidor.getTextWidth(linea) <= anchoTitulo);
    assert.ok(
      texto.includes(linea),
      `la linea envuelta del titulo deberia aparecer dibujada: ${linea}`,
    );
  }

  const anchoPie = 210 - 2 * 15; // pageWidth - 2*margin
  medidor.setFont("helvetica", "normal");
  medidor.setFontSize(8);
  const lineasPie = medidor.splitTextToSize(pieTexto, anchoPie) as string[];
  assert.ok(lineasPie.length > 1);
  for (const linea of lineasPie) {
    assert.ok(medidor.getTextWidth(linea) <= anchoPie);
    assert.ok(
      texto.includes(linea),
      `la linea envuelta del pie deberia aparecer dibujada: ${linea}`,
    );
  }
});

test("resolverLogoParaPdf: PNG y WEBP se incrustan, SVG se omite con aviso", () => {
  const png = resolverLogoParaPdf({
    bytes: new Uint8Array([1, 2, 3]),
    mimeType: "image/png",
  });
  assert.equal(png.logo?.formato, "PNG");
  assert.equal(png.aviso, null);

  const webp = resolverLogoParaPdf({
    bytes: new Uint8Array([1, 2, 3]),
    mimeType: "image/webp",
  });
  assert.equal(webp.logo?.formato, "WEBP");
  assert.equal(webp.aviso, null);

  const svg = resolverLogoParaPdf({
    bytes: new Uint8Array([1, 2, 3]),
    mimeType: "image/svg+xml",
  });
  assert.equal(svg.logo, null);
  assert.ok(typeof svg.aviso === "string" && svg.aviso.length > 0);

  const sinAsset = resolverLogoParaPdf(null);
  assert.equal(sinAsset.logo, null);
  assert.equal(sinAsset.aviso, null);
});

test("elegirAssetLogoPdf: prefiere la variante PNG del branding sobre el logo original", () => {
  const logoSvg = { bytes: new Uint8Array([1]), mimeType: "image/svg+xml" };
  const logoPng = { bytes: new Uint8Array([2]), mimeType: "image/png" };

  // Logo SVG + variante PNG: la variante gana, y resolverLogoParaPdf ya no omite el logo.
  const conVariante = elegirAssetLogoPdf({
    logoAsset: logoSvg,
    logoPngAsset: logoPng,
  });
  assert.equal(conVariante, logoPng);
  assert.equal(resolverLogoParaPdf(conVariante).aviso, null);

  // Logo SVG sin variante (branding publicado antes de este ticket): se cae al comportamiento de siempre.
  const sinVariante = elegirAssetLogoPdf({
    logoAsset: logoSvg,
    logoPngAsset: null,
  });
  assert.equal(sinVariante, logoSvg);
  assert.equal(resolverLogoParaPdf(sinVariante).logo, null);

  // Sin branding en absoluto.
  assert.equal(elegirAssetLogoPdf(null), null);
  assert.equal(elegirAssetLogoPdf(undefined), null);
});
