import { usaPrioridad } from '../src/lib/tickets/clasificacion-labels';
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  aConsulta,
  esEspacio,
  esFecha,
  FILTROS_VACIOS,
  hayFiltro,
  listarDescartados,
  normalizarFiltros,
} from '../src/lib/tablero/filtros';

/**
 * Los filtros del tablero (RF041). Lo que se prueba acá es que un valor que no
 * existe se descarte al leer la URL: ese es el hallazgo 2 de la revisión fría,
 * donde `?tipo=INVENTADO` dejaba el tablero atascado con un error que el
 * usuario no podía quitar ni ubicar.
 */

const leer = (query: string) => normalizarFiltros(new URLSearchParams(query));

test('una URL vacia no filtra nada', () => {
  const { filtros, descartados } = leer('');
  assert.deepEqual(filtros, FILTROS_VACIOS);
  assert.deepEqual(descartados, []);
  assert.equal(hayFiltro(filtros), false);
});

test('los valores validos pasan tal cual', () => {
  const { filtros, descartados } = leer(
    'tipo=FALLA&prioridad=ALTA&espacio=lab:12&desde=2026-03-01&hasta=2026-03-31&soloMios=1',
  );
  assert.deepEqual(filtros, {
    tipo: 'FALLA',
    prioridad: 'ALTA',
    espacio: 'lab:12',
    desde: '2026-03-01',
    hasta: '2026-03-31',
    soloMios: true,
  });
  assert.deepEqual(descartados, []);
  assert.equal(hayFiltro(filtros), true);
});

test('un enlace viejo con tipo=MANTENCION cae en Fallas, sin descartarse', () => {
  const { filtros, descartados } = leer('tipo=MANTENCION');
  assert.equal(filtros.tipo, 'FALLA');
  assert.deepEqual(descartados, []);
});

test('un valor fuera del enum se descarta y se nombra', () => {
  const { filtros, descartados } = leer('tipo=INVENTADO&prioridad=URGENTE');
  // El tipo nunca queda vacío: vuelve al predeterminado (Fallas).
  assert.equal(filtros.tipo, 'FALLA');
  assert.equal(filtros.prioridad, '');
  assert.deepEqual(descartados, ['tipo', 'prioridad']);
});

test('un valor descartado no vuelve a la URL al cambiar otro filtro', () => {
  // El caso exacto del hallazgo: con el valor crudo, cambiar la prioridad
  // dejaba `?tipo=INVENTADO&prioridad=ALTA` y el error intacto.
  const { filtros } = leer('tipo=INVENTADO');
  assert.equal(aConsulta({ ...filtros, prioridad: 'ALTA' }), 'tipo=FALLA&prioridad=ALTA');
});

test('una sala mal escrita se descarta', () => {
  for (const malo of ['lab', 'piso:3', 'lab:abc', 'lab:0', 'lab:-2', 'aula:', ':5', 'lab:1.5']) {
    const { filtros, descartados } = leer(`espacio=${encodeURIComponent(malo)}`);
    assert.equal(filtros.espacio, '', `${malo} deberia descartarse`);
    assert.deepEqual(descartados, ['espacio'], `${malo}`);
  }
  for (const bueno of ['lab:1', 'aula:3', 'lab:9999']) {
    assert.equal(leer(`espacio=${bueno}`).filtros.espacio, bueno);
  }
});

test('una fecha mal escrita o que no existe se descarta', () => {
  for (const malo of ['05-03-2026', '2026-13-01', '2026-02-31', '2026-3-1', 'ayer', '2026-00-10']) {
    const { filtros, descartados } = leer(`desde=${malo}`);
    assert.equal(filtros.desde, '', `${malo} deberia descartarse`);
    assert.deepEqual(descartados, ['desde'], `${malo}`);
  }
  assert.equal(leer('desde=2028-02-29').filtros.desde, '2028-02-29', '2028 es bisiesto');
  // Sin la comprobación de que el día vuelve igual, `new Date` correría este
  // valor al 1 de marzo y el filtro pasaría como válido.
  assert.equal(leer('desde=2026-02-29').filtros.desde, '', '2026 no es bisiesto');
});

test('un rango dado vuelta descarta el hasta, que es el que la API rechazaria', () => {
  const { filtros, descartados } = leer('desde=2026-03-10&hasta=2026-03-05');
  assert.equal(filtros.desde, '2026-03-10');
  assert.equal(filtros.hasta, '');
  assert.deepEqual(descartados, ['hasta']);
});

test('un rango de un solo dia es valido', () => {
  const { filtros, descartados } = leer('desde=2026-03-05&hasta=2026-03-05');
  assert.equal(filtros.desde, '2026-03-05');
  assert.equal(filtros.hasta, '2026-03-05');
  assert.deepEqual(descartados, []);
});

test('soloMios no se descarta nunca: lo que no sea "1" es no filtrar', () => {
  for (const valor of ['0', 'true', 'si', '']) {
    const { filtros, descartados } = leer(`soloMios=${valor}`);
    assert.equal(filtros.soloMios, false, `soloMios=${valor}`);
    assert.deepEqual(descartados, [], `soloMios=${valor}`);
  }
  assert.equal(leer('soloMios=1').filtros.soloMios, true);
});

test('un filtro presente pero vacio no es un descarte', () => {
  const { filtros, descartados } = leer('tipo=&prioridad=&espacio=&desde=&hasta=');
  assert.deepEqual(filtros, FILTROS_VACIOS);
  assert.deepEqual(descartados, []);
});

test('leer y volver a escribir no pierde ni cambia ningun filtro', () => {
  const query = 'tipo=FALLA&prioridad=BAJA&espacio=aula:7&desde=2026-01-01&hasta=2026-01-31&soloMios=1';
  const ida = leer(query).filtros;
  const vuelta = leer(aConsulta(ida));
  assert.deepEqual(vuelta.filtros, ida);
  assert.deepEqual(vuelta.descartados, []);
});

test('la sala viaja con el dos puntos escapado, y vuelve entera', () => {
  // `URLSearchParams` escapa el `:` como `%3A`. La URL queda menos bonita pero
  // es válida y `get()` la devuelve decodificada, así que el viaje es redondo.
  assert.equal(aConsulta({ ...FILTROS_VACIOS, espacio: 'aula:7' }), 'tipo=FALLA&espacio=aula%3A7');
  assert.equal(leer('tipo=FALLA&espacio=aula%3A7').filtros.espacio, 'aula:7');
});

test('el aviso de descartados se lee como una frase', () => {
  assert.equal(listarDescartados([]), '');
  assert.equal(listarDescartados(['tipo']), 'tipo');
  assert.equal(listarDescartados(['tipo', 'prioridad']), 'tipo y prioridad');
  assert.equal(listarDescartados(['tipo', 'espacio', 'desde']), 'tipo, sala y fecha desde');
});

test('los validadores sueltos responden lo mismo que el lector', () => {
  assert.equal(esEspacio('lab:4'), true);
  assert.equal(esEspacio('lab:4x'), false);
  assert.equal(esFecha('2026-12-31'), true);
  assert.equal(esFecha('2026-12-32'), false);
});

test('las solicitudes no tienen prioridad: se descarta el filtro de prioridad', () => {
  const { filtros, descartados } = leer('tipo=SOLICITUD&prioridad=ALTA');
  assert.equal(filtros.tipo, 'SOLICITUD');
  assert.equal(filtros.prioridad, '');
  assert.deepEqual(descartados, []);
  // En fallas, la prioridad se conserva.
  assert.equal(leer('tipo=FALLA&prioridad=ALTA').filtros.prioridad, 'ALTA');
});

test('usaPrioridad: solo las solicitudes no la usan', () => {
  assert.equal(usaPrioridad('SOLICITUD'), false);
  assert.equal(usaPrioridad('FALLA'), true);
  assert.equal(usaPrioridad('MANTENCION'), true);
  assert.equal(usaPrioridad(null), true);
});
