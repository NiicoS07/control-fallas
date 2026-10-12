import assert from 'node:assert/strict';
import test from 'node:test';

import * as XLSX from 'xlsx';

import { buildCsv } from '../src/lib/export/csv';
import {
  anchosXlsx,
  COLUMNAS_TICKETS,
  encabezados,
  filasParaCsv,
  filasParaXlsx,
  type TicketExport,
} from '../src/lib/export/columns';
import { resolverLogoParaPdf } from '../src/lib/reportTemplates/logoPdf';
import { generarPdfConPlantilla } from '../src/lib/reportTemplates/pdfPlantilla';
import { columnasEfectivasTickets } from '../src/lib/reportTemplates/servicio';
import { hojaXlsxConPlantilla } from '../src/lib/reportTemplates/xlsxPlantilla';

const TICKETS: TicketExport[] = [
  { id: 1, titulo: 'Proyector no enciende', estado: 'PENDIENTE', prioridad: 'ALTA', comentarios: [] },
  { id: 2, titulo: 'PC con virus', estado: 'EN_REVISION', prioridad: 'MEDIA', comentarios: [] },
];

/**
 * RF045: el export respeta las columnas y su orden en CSV y XLSX, tanto
 * cuando hay plantilla como cuando no hay ninguna (el default no cambió).
 */

test('CSV: con plantilla, las columnas salen en el orden guardado, no en el del catalogo', () => {
  const columnas = columnasEfectivasTickets({ columnas: ['estado', 'id'] });
  const csv = buildCsv(encabezados(columnas), filasParaCsv(columnas, TICKETS));
  const [cabecera, primeraFila] = csv.replace(/^﻿/, '').split('\r\n');
  assert.equal(cabecera, 'Estado;ID Ticket');
  assert.equal(primeraFila, 'PENDIENTE;1');
});

test('XLSX: con plantilla, las columnas y sus anchos salen en el orden guardado', () => {
  const columnas = columnasEfectivasTickets({ columnas: ['prioridad', 'titulo'] });
  const data = filasParaXlsx(columnas, TICKETS);
  const ws = XLSX.utils.json_to_sheet(data, { header: encabezados(columnas) });
  ws['!cols'] = anchosXlsx(columnas);
  assert.equal(ws['!cols']?.length, 2);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Tickets');
  const buffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });

  const leido = XLSX.read(buffer, { type: 'buffer' });
  const filas = XLSX.utils.sheet_to_json<string[]>(leido.Sheets[leido.SheetNames[0]], { header: 1 });
  assert.deepEqual(filas[0], ['Prioridad', 'Título']);
  assert.deepEqual(filas[1], ['Alta', 'Proyector no enciende']);
});

test('XLSX con plantilla: titulo y encabezado arriba de la tabla, que sigue siendo filtrable', () => {
  const columnas = columnasEfectivasTickets({ columnas: ['id', 'estado'] });
  const ws = hojaXlsxConPlantilla(columnas, TICKETS, { titulo: 'Reporte oficial', encabezadoTexto: 'Depto. Informatica' });

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Tickets');
  const buffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
  const leido = XLSX.read(buffer, { type: 'buffer' });
  const hoja = leido.Sheets[leido.SheetNames[0]];
  const filas = XLSX.utils.sheet_to_json<string[]>(hoja, { header: 1 });

  // Fila 1: título. Fila 2: encabezado. Fila 3: en blanco. Fila 4: la tabla real.
  assert.deepEqual(filas[0], ['Reporte oficial']);
  assert.deepEqual(filas[1], ['Depto. Informatica']);
  assert.deepEqual(filas[2], []);
  assert.deepEqual(filas[3], ['ID Ticket', 'Estado']);
  assert.deepEqual(filas[4], [1, 'PENDIENTE']);
  assert.deepEqual(filas[5], [2, 'EN_REVISION']);

  // El autofiltro apunta solo a la tabla (fila 4 a la 6), no a las filas de arriba.
  assert.equal(hoja['!autofilter']?.ref, 'A4:B6');
});

test('XLSX con plantilla sin encabezado: solo el titulo arriba, una fila menos', () => {
  const columnas = columnasEfectivasTickets({ columnas: ['id'] });
  const ws = hojaXlsxConPlantilla(columnas, TICKETS, { titulo: 'Solo titulo', encabezadoTexto: null });
  const filas = XLSX.utils.sheet_to_json<string[]>(ws, { header: 1 });
  assert.deepEqual(filas[0], ['Solo titulo']);
  assert.deepEqual(filas[1], []);
  assert.deepEqual(filas[2], ['ID Ticket']);
  assert.equal(ws['!autofilter']?.ref, 'A3:A5');
});

test('sin plantilla, las columnas efectivas son identicas al catalogo completo (comportamiento sin cambios)', () => {
  const columnas = columnasEfectivasTickets(null);
  assert.deepEqual(encabezados(columnas), encabezados(COLUMNAS_TICKETS));
  assert.deepEqual(filasParaCsv(columnas, TICKETS), filasParaCsv(COLUMNAS_TICKETS, TICKETS));
});

test('PDF con plantilla: solo aparecen las columnas elegidas, en su orden', () => {
  const columnas = columnasEfectivasTickets({ columnas: ['id', 'estado'] });
  const buffer = generarPdfConPlantilla({
    titulo: 'Reporte de prueba',
    encabezadoTexto: null,
    pieTexto: 'Pie de prueba',
    orientacion: 'VERTICAL',
    columnas,
    filas: TICKETS,
    totalLabel: 'Total de tickets: 2',
    colorPrimario: '#1D3A6B',
    logo: null,
  });

  assert.ok(buffer.subarray(0, 5).toString('latin1') === '%PDF-');
  const texto = buffer.toString('latin1');
  assert.ok(texto.includes('ID Ticket'));
  assert.ok(texto.includes('Estado'));
  // "Prioridad" no se eligio para esta plantilla: no debe aparecer como encabezado de columna.
  assert.ok(!texto.includes('Prioridad'));
  assert.ok(texto.includes('Pie de prueba'));
  // ASCII sin tilde para no depender de como jsPDF codifica la 'á'.
  assert.ok(texto.includes('gina 1 de 1'));
});

test('resolverLogoParaPdf: PNG y WEBP se incrustan, SVG se omite con aviso', () => {
  const png = resolverLogoParaPdf({ bytes: new Uint8Array([1, 2, 3]), mimeType: 'image/png' });
  assert.equal(png.logo?.formato, 'PNG');
  assert.equal(png.aviso, null);

  const webp = resolverLogoParaPdf({ bytes: new Uint8Array([1, 2, 3]), mimeType: 'image/webp' });
  assert.equal(webp.logo?.formato, 'WEBP');
  assert.equal(webp.aviso, null);

  const svg = resolverLogoParaPdf({ bytes: new Uint8Array([1, 2, 3]), mimeType: 'image/svg+xml' });
  assert.equal(svg.logo, null);
  assert.ok(typeof svg.aviso === 'string' && svg.aviso.length > 0);

  const sinAsset = resolverLogoParaPdf(null);
  assert.equal(sinAsset.logo, null);
  assert.equal(sinAsset.aviso, null);
});
