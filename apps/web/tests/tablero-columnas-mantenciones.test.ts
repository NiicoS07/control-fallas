import assert from 'node:assert/strict';
import test from 'node:test';

import {
  columnaDeMantencion,
  compararAbiertasMantencion,
  compararTerminalesMantencion,
  descripcionAlcance,
  descripcionProgreso,
  ordenarColumnaMantencion,
  type TarjetaMantencion,
} from '../src/lib/tablero/columnas-mantenciones';

/**
 * La vista "Mantenciones programadas" del tablero (opción B). Lo que se
 * prueba acá es que la columna sale del avance (tomada o no, cerrada o no) y
 * no del `estado` crudo, y que el orden y el recorte no dependen de montar
 * nada con base de datos.
 */

function tarjeta(parcial: Partial<TarjetaMantencion> & { id: number }): TarjetaMantencion {
  return {
    titulo: `Mantención ${parcial.id}`,
    descripcion: null,
    estado: 'PENDIENTE',
    periodo: '2027-1',
    categoria: 'Limpieza',
    laboratorio: 'Lab 301',
    laboratorioId: 1,
    alcanceEspacioCompleto: true,
    cantidadEquipos: 6,
    progreso: { total: 6, listos: 0, resueltos: 0 },
    conFalla: 0,
    omitidos: 0,
    asignados: [],
    fechaReporte: '2027-01-01T00:00:00.000Z',
    fechaCierre: null,
    puedeAbrir: true,
    ...parcial,
  };
}

test('sin asignados y abierta cae en SIN_TOMAR', () => {
  assert.equal(columnaDeMantencion(tarjeta({ id: 1, estado: 'PENDIENTE', asignados: [] })), 'SIN_TOMAR');
});

test('con al menos un soporte y abierta cae en EN_CURSO, con o sin equipos marcados', () => {
  const unSoporte = [{ usuarioId: 'u1', nombre: 'Soporte 01' }];
  assert.equal(
    columnaDeMantencion(tarjeta({ id: 2, estado: 'EN_REVISION', asignados: unSoporte })),
    'EN_CURSO',
  );
  // Tomada, con equipos ya marcados pero todavía no resuelta del todo.
  assert.equal(
    columnaDeMantencion(
      tarjeta({ id: 3, estado: 'EN_REVISION', asignados: unSoporte, progreso: { total: 6, listos: 3, resueltos: 3 } }),
    ),
    'EN_CURSO',
  );
});

test('cerrada cae en COMPLETAS sin importar los asignados', () => {
  assert.equal(columnaDeMantencion(tarjeta({ id: 4, estado: 'CERRADO', asignados: [] })), 'COMPLETAS');
});

test('cancelada cae en CANCELADAS sin importar los asignados', () => {
  const unSoporte = [{ usuarioId: 'u1', nombre: 'Soporte 01' }];
  assert.equal(columnaDeMantencion(tarjeta({ id: 5, estado: 'CANCELADO', asignados: unSoporte })), 'CANCELADAS');
});

test('las abiertas se ordenan por antigüedad, la más vieja primero', () => {
  const vieja = tarjeta({ id: 1, fechaReporte: '2027-01-01T00:00:00.000Z' });
  const nueva = tarjeta({ id: 2, fechaReporte: '2027-02-01T00:00:00.000Z' });
  assert.deepEqual(ordenarColumnaMantencion('SIN_TOMAR', [nueva, vieja]).map((t) => t.id), [1, 2]);
});

test('a igual fecha, el id desempata para que el orden sea total', () => {
  const a = tarjeta({ id: 5, fechaReporte: '2027-01-01T00:00:00.000Z' });
  const b = tarjeta({ id: 3, fechaReporte: '2027-01-01T00:00:00.000Z' });
  assert.deepEqual(ordenarColumnaMantencion('EN_CURSO', [a, b]).map((t) => t.id), [3, 5]);
  assert.equal(compararAbiertasMantencion(a, b) > 0, true);
});

test('las terminales se ordenan por fecha de cierre, la más reciente primero', () => {
  const antigua = tarjeta({ id: 1, estado: 'CERRADO', fechaCierre: '2027-01-01T00:00:00.000Z' });
  const reciente = tarjeta({ id: 2, estado: 'CERRADO', fechaCierre: '2027-03-01T00:00:00.000Z' });
  assert.deepEqual(ordenarColumnaMantencion('COMPLETAS', [antigua, reciente]).map((t) => t.id), [2, 1]);
  assert.equal(compararTerminalesMantencion(antigua, reciente) > 0, true);
});

test('el alcance se describe igual que en /mantenciones/programadas', () => {
  assert.equal(descripcionAlcance({ alcanceEspacioCompleto: true, cantidadEquipos: 6 }), 'Todo el laboratorio · 6 equipos');
  assert.equal(descripcionAlcance({ alcanceEspacioCompleto: true, cantidadEquipos: 1 }), 'Todo el laboratorio · 1 equipo');
  assert.equal(descripcionAlcance({ alcanceEspacioCompleto: false, cantidadEquipos: 4 }), '4 equipos elegidos');
  assert.equal(descripcionAlcance({ alcanceEspacioCompleto: false, cantidadEquipos: 1 }), '1 equipo elegido');
});

test('el progreso se describe como "N de M listos"', () => {
  assert.equal(descripcionProgreso({ total: 6, listos: 3, resueltos: 4 }), '3 de 6 listos');
  assert.equal(descripcionProgreso({ total: 1, listos: 1, resueltos: 1 }), '1 de 1 listo');
  assert.equal(descripcionProgreso({ total: 6, listos: 0, resueltos: 0 }), '0 de 6 listos');
});
