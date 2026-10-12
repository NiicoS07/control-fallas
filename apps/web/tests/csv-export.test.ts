import assert from 'node:assert/strict';
import test from 'node:test';

import * as XLSX from 'xlsx';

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

test('también neutraliza la fórmula escondida detrás de un TAB o un CR inicial', () => {
  // La planilla descarta el carácter de control inicial y evalúa lo que sigue,
  // así que TAB y CR entran en la lista junto con `= + - @` (OWASP).
  // El TAB no obliga a entrecomillar (no es separador ni fin de registro), así
  // que la celda sale con el prefijo y nada más. El CR sí se entrecomilla.
  assert.equal(escapeCsvCell('\t=1+1'), "'\t=1+1");
  assert.equal(escapeCsvCell('\r=1+1'), '"\'\r=1+1"');
  // Caso realista: una descripción de ticket que arranca con TAB.
  assert.equal(
    escapeCsvCell('\t=HYPERLINK("http://evil","click")'),
    '"\'\t=HYPERLINK(""http://evil"",""click"")"',
  );
  // Un TAB que no está al inicio no es sospechoso de nada.
  assert.equal(escapeCsvCell('serie\tA123'), 'serie\tA123');
});

test('conserva tildes y ñ, con el BOM una sola vez y al inicio', () => {
  const csv = buildCsv(['Ubicación'], [['Año ñandú']]);
  // Se comprueba el punto de código, no la constante contra sí misma: así un
  // escape mal escrito en `csv.ts` no pasa inadvertido.
  assert.equal(UTF8_BOM.length, 1);
  assert.equal(UTF8_BOM.charCodeAt(0), 0xfeff);
  assert.equal(csv.charCodeAt(0), 0xfeff);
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

test('armar el archivo línea por línea da lo mismo que armarlo de una pasada', () => {
  // El export de actividad de plataforma escapa cada fila dentro de su
  // `for await` para no retener las celdas; esto ancla que esa salida es
  // idéntica a la del armado de una sola pasada.
  const header = ['fecha', 'institucion'];
  const rows = [['2026-10-10', 'INACAP, sede'], ['2026-10-11', '=mal']];
  const aMano = `${[csvRow(header, ','), ...rows.map((fila) => csvRow(fila, ','))].join('\r\n')}\r\n`;

  assert.equal(aMano, buildCsv(header, rows, { delimiter: ',', bom: false }));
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

test('un parámetro presente pero vacío se trata como ausente, igual que antes', () => {
  const resolver = (qs: string) => resolveFormatoExport(new URLSearchParams(qs));
  // `get` devuelve `''`, no `null`, así que acá hacen falta los `||`: el código
  // anterior era `searchParams.get('formato') || 'excel'` y daba XLSX.
  assert.equal(resolver('formato='), 'xlsx');
  assert.equal(resolver('format='), 'xlsx');
  assert.equal(resolver('format=&formato=pdf'), 'pdf');
  assert.equal(resolver('format=&formato='), 'xlsx');
});

test('el nombre del archivo lleva institución y fecha, y no rompe la cabecera', () => {
  // Instante fijo: son las 21:30 del 10 en Chile, o sea las 00:30 del 11 en
  // UTC. El nombre tiene que decir el 10, que es el día chileno.
  const ahora = new Date('2026-10-11T00:30:00Z');
  const hoy = '2026-10-10';
  assert.equal(nombreArchivoExport('reporte-tickets', 'inacap', 'csv', ahora), `reporte-tickets-inacap-${hoy}.csv`);
  assert.equal(nombreArchivoExport('reporte-tickets', null, 'xlsx', ahora), `reporte-tickets-${hoy}.xlsx`);
  // Nada que pueda cerrar el `filename="..."` sobrevive al armado.
  assert.equal(nombreArchivoExport('reporte-tickets', 'in"ac ap', 'pdf', ahora), `reporte-tickets-inacap-${hoy}.pdf`);
  // Sin `ahora` usa el reloj, y el día sigue siendo el chileno: `en-CA` con la
  // zona da el mismo `YYYY-MM-DD` sin pasar por el helper que se está probando.
  // Se acepta el día de antes o el de después por si cae justo la medianoche.
  const dias = [new Date(Date.now() - 1000), new Date(), new Date(Date.now() + 1000)].map((d) =>
    new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Santiago' }).format(d),
  );
  const nombre = nombreArchivoExport('reporte-tickets', 'inacap', 'csv');
  assert.ok(
    dias.some((dia) => nombre === `reporte-tickets-inacap-${dia}.csv`),
    `${nombre} no coincide con ninguno de ${dias.join(', ')}`,
  );
});

const TICKET_DE_PRUEBA = {
  id: 7,
  titulo: 'Proyector sin señal',
  estado: 'PENDIENTE',
  tipo: 'FALLA',
  prioridad: 'ALTA',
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

test('las columnas de tipo y prioridad usan las etiquetas legibles compartidas', () => {
  const headers = encabezados(COLUMNAS_TICKETS);
  const valor = (ticket: typeof TICKET_DE_PRUEBA, header: string) =>
    filasParaCsv(COLUMNAS_TICKETS, [ticket])[0][headers.indexOf(header)];

  // Las etiquetas salen de lib/tickets/clasificacion-labels, la misma fuente
  // que usan los badges de la web: nunca el valor crudo del enum.
  assert.equal(valor({ ...TICKET_DE_PRUEBA, tipo: 'FALLA' }, 'Tipo'), 'Falla');
  assert.equal(valor({ ...TICKET_DE_PRUEBA, tipo: 'MANTENCION' }, 'Tipo'), 'Mantención');
  assert.equal(valor({ ...TICKET_DE_PRUEBA, prioridad: 'BAJA' }, 'Prioridad'), 'Baja');
  assert.equal(valor({ ...TICKET_DE_PRUEBA, prioridad: 'MEDIA' }, 'Prioridad'), 'Media');
  assert.equal(valor({ ...TICKET_DE_PRUEBA, prioridad: 'ALTA' }, 'Prioridad'), 'Alta');

  // Las dos columnas de la base son NOT NULL con default, así que esto no
  // debería pasar nunca; si pasa, la celda queda vacía y no rompe el archivo.
  assert.equal(valor({ ...TICKET_DE_PRUEBA, tipo: 'OTRA_COSA' }, 'Tipo'), '');
  assert.equal(valor({ ...TICKET_DE_PRUEBA, prioridad: null as never }, 'Prioridad'), '');
});

test('las fechas de las columnas salen en hora de Chile, no en la del proceso', () => {
  // `2026-10-01T12:00:00Z` son las 09:00 en Chile; corriendo en UTC antes salía
  // `01-10-2026, 12:00:00`. El detalle del formato se prueba en `fechas.test.ts`.
  const [fila] = filasParaCsv(COLUMNAS_TICKETS, [TICKET_DE_PRUEBA]);
  const headers = encabezados(COLUMNAS_TICKETS);
  assert.equal(fila[headers.indexOf('Fecha Reporte')], '01-10-2026, 09:00:00');
  assert.equal(fila[headers.indexOf('Fecha Actualización')], '02-10-2026, 09:00:00');
  // Sin fecha de cierre sigue saliendo el `N/A` de siempre.
  assert.equal(fila[headers.indexOf('Fecha Cierre')], 'N/A');
});

test('la fecha chilena llega igual al XLSX, leída del archivo', () => {
  // Ida y vuelta sobre el libro real: el XLSX y el CSV salen de las mismas
  // columnas, así que lo que se comprueba acá es que la celda viaja sin que
  // SheetJS la reinterprete como fecha del proceso.
  const headers = encabezados(COLUMNAS_TICKETS);
  const ws = XLSX.utils.json_to_sheet(filasParaXlsx(COLUMNAS_TICKETS, [TICKET_DE_PRUEBA]), {
    header: headers,
  });
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Tickets');
  const buffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });

  const leido = XLSX.read(buffer, { type: 'buffer' });
  const filas = XLSX.utils.sheet_to_json<string[]>(leido.Sheets[leido.SheetNames[0]], {
    header: 1,
    raw: true,
    blankrows: false,
  });
  assert.equal(filas[1][headers.indexOf('Fecha Reporte')], '01-10-2026, 09:00:00');
});

test('una fila de ticket con comillas y saltos de línea queda en un registro bien formado', () => {
  const csv = buildCsv(
    encabezados(COLUMNAS_TICKETS),
    filasParaCsv(COLUMNAS_TICKETS, [TICKET_DE_PRUEBA]),
    { bom: false },
  );
  const lineas = csv.split('\r\n');

  assert.equal(lineas[0].split(';')[0], 'ID Ticket');
  // Tipo y prioridad (RF039 / RF043) salen con la etiqueta legible, no con el
  // valor del enum, y van agrupadas con el estado.
  assert.ok(lineas[1].startsWith('7;Proyector sin señal;PENDIENTE;Falla;Alta;'));
  // La descripción trae `;`, comillas y un salto de línea: va entrecomillada,
  // con las comillas duplicadas, y el salto queda dentro del campo.
  assert.ok(csv.includes('"No enciende;\n""revisar"" cable"'));
  assert.ok(csv.includes('Proyector - Epson X49 (EQ-001)'));
  assert.ok(csv.includes('Lab Redes'));
  assert.ok(csv.includes('Sin asignar'));
  // Fecha de cierre vacía se exporta como N/A, igual que en el XLSX de antes.
  assert.ok(lineas[1].endsWith(';N/A;2'));
});

/**
 * Ida y vuelta sobre la salida real: es lo único que atrapa una regresión de
 * entrecomillado antes de que alguien abra el archivo. No reemplaza probarlo a
 * mano en Excel y LibreOffice, que es el criterio de aceptación del ticket.
 */
test('el CSV se vuelve a leer con una celda por columna, con ; comillas y salto adentro', () => {
  const csv = buildCsv(
    encabezados(COLUMNAS_TICKETS),
    filasParaCsv(COLUMNAS_TICKETS, [TICKET_DE_PRUEBA]),
  );

  const libro = XLSX.read(csv, { type: 'string', raw: true, FS: ';' });
  const filas = XLSX.utils.sheet_to_json<string[]>(libro.Sheets[libro.SheetNames[0]], {
    header: 1,
    raw: true,
    blankrows: false,
  });

  // El salto de línea dentro de la descripción no parte el registro.
  assert.equal(filas.length, 2);
  assert.equal(filas[1].length, COLUMNAS_TICKETS.length);

  // Cada celda se busca por su encabezado, no por un índice a mano: la fila ya
  // quedó fijada en largo arriba, y así agregar una columna no obliga a
  // renumerar el test.
  const headers = encabezados(COLUMNAS_TICKETS);
  const celda = (header: string) => filas[1][headers.indexOf(header)];

  // El campo con `;`, comillas y salto de línea vuelve como UNA sola celda,
  // con las comillas desduplicadas y el salto intacto.
  assert.equal(celda('Descripción'), 'No enciende;\n"revisar" cable');
  // Y el resto de las columnas no se corrió de lugar.
  assert.equal(celda('Título'), 'Proyector sin señal');
  assert.equal(celda('Tipo'), 'Falla');
  assert.equal(celda('Prioridad'), 'Alta');
  assert.equal(celda('Equipos Afectados'), 'Proyector - Epson X49 (EQ-001)');
  assert.equal(celda('Ubicación'), 'Lab Redes');
  assert.equal(celda('Asignado a'), 'Sin asignar');
});
