import assert from 'node:assert/strict';
import test from 'node:test';

import {
  buildCsv,
  csvRow,
  escapeCsvCell,
  nombreArchivoExport,
  resolveFormatoExport,
  UTF8_BOM,
} from '../src/lib/export/csv';
import {
  COLUMNAS_TICKETS,
  encabezados,
  filasParaCsv,
  filasParaXlsx,
} from '../src/lib/export/columns';

test('deja pasar sin tocar los valores que no necesitan escape', () => {
  assert.equal(escapeCsvCell('PENDIENTE'), 'PENDIENTE');
  assert.equal(escapeCsvCell('Proyector sala 3'), 'Proyector sala 3');
  // Con separador `;` una coma dentro del campo no obliga a entrecomillar.
  assert.equal(escapeCsvCell('10-10-2026, 14:03'), '10-10-2026, 14:03');
  assert.equal(escapeCsvCell(42), '42');
  assert.equal(escapeCsvCell(null), '');
  assert.equal(escapeCsvCell(undefined), '');
});

test('entrecomilla cuando aparece el separador, comillas o saltos de línea', () => {
  assert.equal(escapeCsvCell('Lab A; Lab B'), '"Lab A; Lab B"');
  assert.equal(escapeCsvCell('cable "HDMI" suelto'), '"cable ""HDMI"" suelto"');
  assert.equal(escapeCsvCell('linea 1\nlinea 2'), '"linea 1\nlinea 2"');
  assert.equal(escapeCsvCell('linea 1\r\nlinea 2'), '"linea 1\r\nlinea 2"');
  // Con separador `,` la coma sí obliga a entrecomillar y el `;` no.
  assert.equal(escapeCsvCell('a,b', ','), '"a,b"');
  assert.equal(escapeCsvCell('a;b', ','), 'a;b');
});

test('neutraliza las celdas que una planilla interpretaría como fórmula', () => {
  assert.equal(escapeCsvCell('=1+1'), "'=1+1");
  assert.equal(escapeCsvCell('+56912345678'), "'+56912345678");
  assert.equal(escapeCsvCell('-5'), "'-5");
  assert.equal(escapeCsvCell('@usuario'), "'@usuario");
  // El prefijo va antes del entrecomillado, no dentro de las comillas.
  assert.equal(escapeCsvCell('=HYPERLINK("x");y'), '"\'=HYPERLINK(""x"");y"');
  // Un `=` que no está al inicio no es fórmula y no se toca.
  assert.equal(escapeCsvCell('tension = 220V'), 'tension = 220V');
});

test('conserva tildes y ñ, con el BOM una sola vez y al inicio', () => {
  const csv = buildCsv(['Ubicación'], [['Año ñandú']]);
  assert.ok(csv.startsWith(UTF8_BOM));
  assert.equal(csv.indexOf(UTF8_BOM, 1), -1);
  assert.equal(csv, `${UTF8_BOM}Ubicación\r\nAño ñandú\r\n`);
});

test('arma el CSV con CRLF entre registros y cierra el archivo con CRLF', () => {
  const csv = buildCsv(['a', 'b'], [['1', '2'], ['3', '4']], { bom: false });
  assert.equal(csv, 'a;b\r\n1;2\r\n3;4\r\n');
  assert.equal(csv.split('\r\n').length - 1, 3);
});

test('respeta el separador y el BOM que pide cada export', () => {
  // El export de plataforma: coma y sin BOM.
  assert.equal(buildCsv(['a', 'b'], [['x', 'y']], { delimiter: ',', bom: false }), 'a,b\r\nx,y\r\n');
  assert.equal(csvRow(['a', 'b'], ','), 'a,b');
});

test('un CSV sin filas igual trae el encabezado', () => {
  assert.equal(buildCsv(['a', 'b'], [], { bom: false }), 'a;b\r\n');
});

test('resuelve el formato nuevo y mantiene el parámetro anterior', () => {
  const resolver = (qs: string) => resolveFormatoExport(new URLSearchParams(qs));
  // RF047: parámetro nuevo.
  assert.equal(resolver('format=csv'), 'csv');
  assert.equal(resolver('format=xlsx'), 'xlsx');
  assert.equal(resolver('format=pdf'), 'pdf');
  assert.equal(resolver('format=CSV'), 'csv');
  // Compatibilidad: sin `format` se usa `formato`, y sin ninguno de los dos
  // sigue siendo XLSX como antes.
  assert.equal(resolver('formato=excel'), 'xlsx');
  assert.equal(resolver('formato=pdf'), 'pdf');
  assert.equal(resolver(''), 'xlsx');
  // `format` manda sobre `formato`.
  assert.equal(resolver('format=csv&formato=pdf'), 'csv');
  // Valor desconocido: la ruta responde 400.
  assert.equal(resolver('format=docx'), null);
  assert.equal(resolver('formato=json'), null);
});

test('el nombre del archivo lleva institución y fecha, y no rompe la cabecera', () => {
  const hoy = new Date().toISOString().split('T')[0];
  assert.equal(nombreArchivoExport('reporte-tickets', 'inacap', 'csv'), `reporte-tickets-inacap-${hoy}.csv`);
  assert.equal(nombreArchivoExport('reporte-tickets', null, 'xlsx'), `reporte-tickets-${hoy}.xlsx`);
  // Nada que pueda cerrar el `filename="..."` sobrevive al armado.
  assert.equal(nombreArchivoExport('reporte-tickets', 'in"ac ap', 'pdf'), `reporte-tickets-inacap-${hoy}.pdf`);
});

const TICKET_DE_PRUEBA = {
  id: 7,
  titulo: 'Proyector sin señal',
  estado: 'PENDIENTE',
  descripcion: 'No enciende;\n"revisar" cable',
  asignadoANombre: null,
  createdAt: new Date('2026-10-01T12:00:00Z'),
  updatedAt: new Date('2026-10-02T12:00:00Z'),
  fechaCierre: null,
  comentarios: [{ id: 1 }, { id: 2 }],
  itemsEquipo: [
    {
      equipo: {
        codigoQR: 'EQ-001',
        tipo: { nombre: 'Proyector' },
        marca: { nombre: 'Epson' },
        modelo: { nombre: 'X49' },
        laboratorio: { nombre: 'Lab Redes' },
        aula: null,
      },
    },
  ],
};

test('el CSV y el XLSX de tickets comparten exactamente las mismas columnas', () => {
  const headers = encabezados(COLUMNAS_TICKETS);
  const [filaCsv] = filasParaCsv(COLUMNAS_TICKETS, [TICKET_DE_PRUEBA]);
  const [filaXlsx] = filasParaXlsx(COLUMNAS_TICKETS, [TICKET_DE_PRUEBA]);

  assert.deepEqual(Object.keys(filaXlsx), headers);
  assert.deepEqual(filaCsv, headers.map((header) => filaXlsx[header]));
});

test('una fila de ticket con comillas y saltos de línea queda en un registro bien formado', () => {
  const csv = buildCsv(
    encabezados(COLUMNAS_TICKETS),
    filasParaCsv(COLUMNAS_TICKETS, [TICKET_DE_PRUEBA]),
    { bom: false },
  );
  const lineas = csv.split('\r\n');

  assert.equal(lineas[0].split(';')[0], 'ID Ticket');
  assert.ok(lineas[1].startsWith('7;Proyector sin señal;PENDIENTE;'));
  // La descripción trae `;`, comillas y un salto de línea: va entrecomillada,
  // con las comillas duplicadas, y el salto queda dentro del campo.
  assert.ok(csv.includes('"No enciende;\n""revisar"" cable"'));
  assert.ok(csv.includes('Proyector - Epson X49 (EQ-001)'));
  assert.ok(csv.includes('Lab Redes'));
  assert.ok(csv.includes('Sin asignar'));
  // Fecha de cierre vacía se exporta como N/A, igual que en el XLSX de antes.
  assert.ok(lineas[1].endsWith(';N/A;2'));
});
