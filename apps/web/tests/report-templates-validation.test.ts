import assert from 'node:assert/strict';
import test from 'node:test';

import { ApiError } from '../src/lib/api/rest';
import {
  COLUMNAS_HISTORIAL_EQUIPOS,
  COLUMNAS_TICKETS,
  clavesDeColumnas,
  columnasPorClaves,
} from '../src/lib/export/columns';
import {
  columnasEfectivasHistorialEquipos,
  columnasEfectivasTickets,
} from '../src/lib/reportTemplates/servicio';
import {
  LARGO_MAXIMO_ENCABEZADO,
  LARGO_MAXIMO_PIE,
  LARGO_MAXIMO_TITULO,
} from '../src/lib/reportTemplates/tipos';
import { parseExpectedVersion, parsePlantillaInput } from '../src/lib/reportTemplates/validacion';

function bodyBase(overrides: Record<string, unknown> = {}) {
  return {
    titulo: 'Reporte de Tickets',
    columnas: ['id', 'titulo', 'estado'],
    ...overrides,
  };
}

test('acepta un cuerpo minimo y completa los valores por defecto', () => {
  const input = parsePlantillaInput(bodyBase(), 'TICKETS');
  assert.equal(input.titulo, 'Reporte de Tickets');
  assert.equal(input.encabezadoTexto, null);
  assert.equal(input.pieTexto, null);
  assert.equal(input.mostrarLogo, true);
  assert.deepEqual(input.columnas, ['id', 'titulo', 'estado']);
  assert.equal(input.orientacion, 'VERTICAL');
});

test('exige titulo no vacio', () => {
  assert.throws(
    () => parsePlantillaInput(bodyBase({ titulo: '' }), 'TICKETS'),
    (error) => error instanceof ApiError && error.status === 400,
  );
  assert.throws(
    () => parsePlantillaInput(bodyBase({ titulo: '   ' }), 'TICKETS'),
    (error) => error instanceof ApiError && error.status === 400,
  );
  assert.throws(
    () => parsePlantillaInput(bodyBase({ titulo: null }), 'TICKETS'),
    (error) => error instanceof ApiError && error.status === 400,
  );
});

test('respeta los largos maximos de titulo, encabezado y pie', () => {
  assert.throws(() => parsePlantillaInput(bodyBase({ titulo: 'x'.repeat(LARGO_MAXIMO_TITULO + 1) }), 'TICKETS'));
  // En el limite exacto no falla.
  parsePlantillaInput(bodyBase({ titulo: 'x'.repeat(LARGO_MAXIMO_TITULO) }), 'TICKETS');

  assert.throws(() => parsePlantillaInput(
    bodyBase({ encabezadoTexto: 'x'.repeat(LARGO_MAXIMO_ENCABEZADO + 1) }),
    'TICKETS',
  ));
  assert.throws(() => parsePlantillaInput(
    bodyBase({ pieTexto: 'x'.repeat(LARGO_MAXIMO_PIE + 1) }),
    'TICKETS',
  ));
});

test('un encabezado o pie vacio se guarda como null, no como cadena vacia', () => {
  const input = parsePlantillaInput(bodyBase({ encabezadoTexto: '   ', pieTexto: '' }), 'TICKETS');
  assert.equal(input.encabezadoTexto, null);
  assert.equal(input.pieTexto, null);
});

test('exige al menos una columna', () => {
  assert.throws(
    () => parsePlantillaInput(bodyBase({ columnas: [] }), 'TICKETS'),
    (error) => error instanceof ApiError && error.status === 400,
  );
  assert.throws(() => parsePlantillaInput(bodyBase({ columnas: null }), 'TICKETS'));
  assert.throws(() => parsePlantillaInput(bodyBase({ columnas: 'id' }), 'TICKETS'));
});

test('rechaza una clave de columna que no exista para ese tipo', () => {
  assert.throws(
    () => parsePlantillaInput(bodyBase({ columnas: ['id', 'columna-inventada'] }), 'TICKETS'),
    (error) => error instanceof ApiError && error.status === 400,
  );
  // Una clave valida para HISTORIAL_EQUIPOS no es valida para TICKETS.
  assert.throws(() => parsePlantillaInput(bodyBase({ columnas: ['codigoQR'] }), 'TICKETS'));
  // Y sí se acepta para su propio tipo.
  parsePlantillaInput({ titulo: 'Historial', columnas: ['codigoQR'] }, 'HISTORIAL_EQUIPOS');
});

test('una columna repetida se ignora sin ser un error', () => {
  const input = parsePlantillaInput(bodyBase({ columnas: ['id', 'id', 'titulo'] }), 'TICKETS');
  assert.deepEqual(input.columnas, ['id', 'titulo']);
});

test('conserva el orden de columnas tal cual llega, no el orden del catalogo', () => {
  const input = parsePlantillaInput(bodyBase({ columnas: ['estado', 'id', 'titulo'] }), 'TICKETS');
  assert.deepEqual(input.columnas, ['estado', 'id', 'titulo']);
});

test('mostrarLogo y orientacion validan su tipo', () => {
  assert.throws(() => parsePlantillaInput(bodyBase({ mostrarLogo: 'si' }), 'TICKETS'));
  assert.throws(() => parsePlantillaInput(bodyBase({ orientacion: 'DIAGONAL' }), 'TICKETS'));
  const input = parsePlantillaInput(bodyBase({ mostrarLogo: false, orientacion: 'HORIZONTAL' }), 'TICKETS');
  assert.equal(input.mostrarLogo, false);
  assert.equal(input.orientacion, 'HORIZONTAL');
});

test('parseExpectedVersion acepta null, numeros y cadenas numericas; rechaza el resto', () => {
  assert.equal(parseExpectedVersion(null), null);
  assert.equal(parseExpectedVersion(undefined), null);
  assert.equal(parseExpectedVersion(3), 3);
  assert.equal(parseExpectedVersion('3'), 3);
  assert.throws(() => parseExpectedVersion('no-numero'));
  assert.throws(() => parseExpectedVersion(-1));
  assert.throws(() => parseExpectedVersion(1.5));
});

test('columnasPorClaves respeta el orden de las claves pedidas, no el del catalogo', () => {
  const seleccion = columnasPorClaves(COLUMNAS_TICKETS, ['estado', 'id']);
  assert.deepEqual(seleccion.map((c) => c.key), ['estado', 'id']);
});

test('columnasPorClaves ignora una clave que no existe en el catalogo', () => {
  const seleccion = columnasPorClaves(COLUMNAS_TICKETS, ['id', 'no-existe']);
  assert.deepEqual(seleccion.map((c) => c.key), ['id']);
});

test('clavesDeColumnas expone las claves en el orden por defecto del catalogo', () => {
  assert.deepEqual(clavesDeColumnas(COLUMNAS_TICKETS), COLUMNAS_TICKETS.map((c) => c.key));
});

test('sin plantilla, las columnas efectivas son exactamente las del catalogo completo, en su orden', () => {
  assert.deepEqual(columnasEfectivasTickets(null), [...COLUMNAS_TICKETS]);
  assert.deepEqual(columnasEfectivasHistorialEquipos(null), [...COLUMNAS_HISTORIAL_EQUIPOS]);
});

test('con plantilla, las columnas efectivas quedan filtradas y en el orden guardado', () => {
  const efectivas = columnasEfectivasTickets({ columnas: ['prioridad', 'id'] });
  assert.deepEqual(efectivas.map((c) => c.key), ['prioridad', 'id']);
});
