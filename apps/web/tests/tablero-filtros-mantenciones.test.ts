import assert from 'node:assert/strict';
import test from 'node:test';

import {
  aConsultaMantenciones,
  esLaboratorioId,
  esPeriodo,
  esSoporteId,
  FILTROS_MANTENCIONES_VACIOS,
  hayFiltroMantenciones,
  listarDescartadosMantenciones,
  normalizarFiltrosMantenciones,
} from '../src/lib/tablero/filtros-mantenciones';

const leer = (query: string) => normalizarFiltrosMantenciones(new URLSearchParams(query));

test('una URL vacia no filtra nada', () => {
  const { filtros, descartados } = leer('');
  assert.deepEqual(filtros, FILTROS_MANTENCIONES_VACIOS);
  assert.deepEqual(descartados, []);
  assert.equal(hayFiltroMantenciones(filtros), false);
});

test('los valores validos pasan tal cual', () => {
  const { filtros, descartados } = leer('periodo=2027-1&laboratorio=12&soporte=cku1abc23');
  assert.deepEqual(filtros, { periodo: '2027-1', laboratorio: '12', soporte: 'cku1abc23' });
  assert.deepEqual(descartados, []);
  assert.equal(hayFiltroMantenciones(filtros), true);
});

test('un laboratorio mal escrito se descarta', () => {
  for (const malo of ['abc', '0', '-2', '1.5', 'lab:1']) {
    const { filtros, descartados } = leer(`laboratorio=${encodeURIComponent(malo)}`);
    assert.equal(filtros.laboratorio, '', `${malo} deberia descartarse`);
    assert.deepEqual(descartados, ['laboratorio'], malo);
  }
});

test('un periodo vacio o demasiado largo se descarta', () => {
  assert.deepEqual(leer('periodo=' + encodeURIComponent('x'.repeat(81))).descartados, ['periodo']);
  // `periodo=` sin valor es "no filtrar", no un descarte: lo trata el lector genérico.
  assert.deepEqual(leer('periodo=').descartados, []);
  assert.equal(leer('periodo=' + 'x'.repeat(80)).filtros.periodo, 'x'.repeat(80));
});

test('un filtro presente pero vacio no es un descarte', () => {
  const { filtros, descartados } = leer('periodo=&laboratorio=&soporte=');
  assert.deepEqual(filtros, FILTROS_MANTENCIONES_VACIOS);
  assert.deepEqual(descartados, []);
});

test('leer y volver a escribir no pierde ni cambia ningun filtro', () => {
  const query = 'periodo=2026-2&laboratorio=5&soporte=u-1';
  const ida = leer(query).filtros;
  const vuelta = leer(aConsultaMantenciones(ida));
  assert.deepEqual(vuelta.filtros, ida);
  assert.deepEqual(vuelta.descartados, []);
});

test('la consulta siempre marca vista=mantenciones, incluso sin filtros', () => {
  // Si no se reafirmara, "quitar filtros" (o cambiar cualquiera) reconstruye
  // la URL sin la marca, y como el tablero por defecto muestra reportes, la
  // pestaña "Mantenciones programadas" se vería de nuevo como "Reportes".
  assert.equal(aConsultaMantenciones(FILTROS_MANTENCIONES_VACIOS), 'vista=mantenciones');
  const params = new URLSearchParams(aConsultaMantenciones({ periodo: '2027-1', laboratorio: '', soporte: '' }));
  assert.equal(params.get('vista'), 'mantenciones');
  assert.equal(params.get('periodo'), '2027-1');
});

test('el aviso de descartados se lee como una frase', () => {
  assert.equal(listarDescartadosMantenciones([]), '');
  assert.equal(listarDescartadosMantenciones(['periodo']), 'período');
  assert.equal(listarDescartadosMantenciones(['periodo', 'laboratorio']), 'período y laboratorio');
  assert.equal(
    listarDescartadosMantenciones(['periodo', 'laboratorio', 'soporte']),
    'período, laboratorio y soporte asignado',
  );
});

test('los validadores sueltos responden lo mismo que el lector', () => {
  assert.equal(esLaboratorioId('4'), true);
  assert.equal(esLaboratorioId('4x'), false);
  assert.equal(esLaboratorioId('0'), false);
  assert.equal(esSoporteId('cku1abc23'), true);
  assert.equal(esSoporteId(''), false);
  assert.equal(esSoporteId('tiene espacio'), false);
  assert.equal(esPeriodo('2027-1'), true);
  assert.equal(esPeriodo(''), false);
  assert.equal(esPeriodo('x'.repeat(81)), false);
});
