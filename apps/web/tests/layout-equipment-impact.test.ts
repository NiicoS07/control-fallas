import assert from 'node:assert/strict';
import test from 'node:test';

import { calcularImpactoLayout, extraerEquiposDeLayout, parseEquiposDesasignadosDeDetalle, type EquipoResumenLayout, type SlotLayout } from '../src/lib/layout-equipment-impact';

/**
 * Ticket "layout-guardado-no-desasigna": el editor de layout guardaba sin
 * avisar que iba a desasignar equipos (handleSave stripeaba equipoId de
 * todos los slots sin mirar si el grid realmente los habia perdido). Esta
 * suite cubre la logica pura que decide, antes de llamar al servidor, que
 * equipos se van a desasignar con el grid que se va a guardar.
 */

function slot(parcial: Partial<SlotLayout> & { type: SlotLayout['type'] }): SlotLayout {
  return { id: `${parcial.x ?? 0}-${parcial.y ?? 0}`, x: 0, y: 0, ...parcial };
}

function equipo(parcial: Partial<EquipoResumenLayout> & { id: number }): EquipoResumenLayout {
  return { tipoNombre: 'PC', rol: null, credencialDocenteId: null, credencialUsername: null, ...parcial };
}

test('calcularImpactoLayout: sin cambios en el grid, no desasigna nada', () => {
  const equipos = new Map([[1, equipo({ id: 1, rol: 'ESTUDIANTE' })]]);
  const grid: SlotLayout[][] = [[slot({ type: 'ESTUDIANTE', equipoId: 1 })]];

  const { equiposDesasignados, gridParaGuardar } = calcularImpactoLayout(grid, equipos);

  assert.deepEqual(equiposDesasignados, []);
  assert.equal(gridParaGuardar[0][0].equipoId, 1);
  assert.equal(gridParaGuardar[0][0].equipo, undefined); // nunca reenvia el snapshot anidado
});

test('calcularImpactoLayout: un slot que ya no aparece en el grid desasigna su equipo', () => {
  const equipos = new Map([
    [1, equipo({ id: 1, rol: 'ESTUDIANTE' })],
    [2, equipo({ id: 2, rol: 'ESTUDIANTE' })],
  ]);
  // El grid se regenero (resize/preset/"Limpiar Todo"): los slots nuevos no
  // traen equipoId.
  const grid: SlotLayout[][] = [[slot({ type: 'ESTUDIANTE' }), slot({ type: 'ESTUDIANTE' })]];

  const { equiposDesasignados } = calcularImpactoLayout(grid, equipos);

  assert.deepEqual(equiposDesasignados.map((e) => e.id), [1, 2]);
});

test('calcularImpactoLayout: cambiar el tipo de un slot a uno incompatible desasigna ese equipo aunque conserve equipoId', () => {
  const equipos = new Map([[6, equipo({ id: 6, rol: 'DOCENTE', credencialDocenteId: 'cred-1', credencialUsername: 'sala-504' })]]);
  // El usuario uso la herramienta "Pasillo" sobre el slot del equipo docente
  // sin que el editor le soltara el equipoId.
  const grid: SlotLayout[][] = [[slot({ type: 'PASILLO', equipoId: 6 })]];

  const { equiposDesasignados, gridParaGuardar } = calcularImpactoLayout(grid, equipos);

  assert.equal(equiposDesasignados.length, 1);
  assert.equal(equiposDesasignados[0].id, 6);
  assert.equal(equiposDesasignados[0].credencialDocenteId, 'cred-1');
  assert.equal(gridParaGuardar[0][0].equipoId, undefined);
});

test('calcularImpactoLayout: un proyector sin "proyector" en su tipo de equipo no es compatible con un slot PROYECTOR', () => {
  const equipos = new Map([[9, equipo({ id: 9, tipoNombre: 'PC Escritorio' })]]);
  const grid: SlotLayout[][] = [[slot({ type: 'PROYECTOR', equipoId: 9 })]];

  const { equiposDesasignados } = calcularImpactoLayout(grid, equipos);

  assert.equal(equiposDesasignados.length, 1);
  assert.equal(equiposDesasignados[0].id, 9);
});

test('calcularImpactoLayout: un equipo DOCENTE sigue valido en un slot DOCENTE y uno ESTUDIANTE no entra en uno DOCENTE', () => {
  const equipos = new Map([
    [1, equipo({ id: 1, rol: 'DOCENTE' })],
    [2, equipo({ id: 2, rol: 'ESTUDIANTE' })],
  ]);
  const grid: SlotLayout[][] = [[slot({ type: 'DOCENTE', equipoId: 1 }), slot({ type: 'DOCENTE', equipoId: 2 })]];

  const { equiposDesasignados, gridParaGuardar } = calcularImpactoLayout(grid, equipos);

  assert.deepEqual(equiposDesasignados.map((e) => e.id), [2]);
  assert.equal(gridParaGuardar[0][0].equipoId, 1);
  assert.equal(gridParaGuardar[0][1].equipoId, undefined);
});

test('extraerEquiposDeLayout: lee el equipoId y los datos del equipo hidratado por el GET del laboratorio', () => {
  const layout = [
    [
      {
        id: '0-0', x: 0, y: 0, type: 'DOCENTE', equipoId: 6,
        equipo: {
          id: 6, codigoQR: 'DOC-1', rol: 'DOCENTE',
          tipo: { nombre: 'PC Docente' },
          credencialDocenteId: 'cred-1',
          credencialDocente: { id: 'cred-1', username: 'sala-504' },
        },
      },
    ],
  ];

  const resultado = extraerEquiposDeLayout(layout);

  assert.equal(resultado.size, 1);
  const equipo6 = resultado.get(6);
  assert.ok(equipo6);
  assert.equal(equipo6?.tipoNombre, 'PC Docente');
  assert.equal(equipo6?.rol, 'DOCENTE');
  assert.equal(equipo6?.credencialDocenteId, 'cred-1');
  assert.equal(equipo6?.credencialUsername, 'sala-504');
});

test('extraerEquiposDeLayout: un layout vacio o sin equipos no revienta y devuelve un mapa vacio', () => {
  assert.equal(extraerEquiposDeLayout(null).size, 0);
  assert.equal(extraerEquiposDeLayout([]).size, 0);
  assert.equal(extraerEquiposDeLayout([[{ id: '0-0', x: 0, y: 0, type: 'PASILLO' }]]).size, 0);
});

test('calcularImpactoLayout: el editor de aulas (solo PROYECTOR/VACIO) reusa la misma logica sin cambios', () => {
  const equipos = new Map([[9, equipo({ id: 9, tipoNombre: 'Proyector Epson' })]]);
  // "Borrar/Vaciar" en el editor de aulas deja el slot en VACIO sin soltar
  // el equipoId -- igual que PASILLO en laboratorios, debe caer.
  const grid: SlotLayout[][] = [[slot({ type: 'VACIO', equipoId: 9 })]];

  const { equiposDesasignados, gridParaGuardar } = calcularImpactoLayout(grid, equipos);

  assert.equal(equiposDesasignados.length, 1);
  assert.equal(equiposDesasignados[0].id, 9);
  assert.equal(gridParaGuardar[0][0].equipoId, undefined);
});

test('parseEquiposDesasignadosDeDetalle: lee la lista real que manda el 409 LAYOUT_IMPACT_MISMATCH', () => {
  const details = {
    equiposDesasignados: [
      { id: 6, codigoQR: 'DOC-1', tipoNombre: 'PC Docente', rol: 'DOCENTE', credencialDocenteId: 'cred-1', credencialUsername: 'sala-504' },
      { id: 1, codigoQR: null, tipoNombre: 'PC Estudiante', rol: 'ESTUDIANTE', credencialDocenteId: null, credencialUsername: null },
    ],
  };

  const resultado = parseEquiposDesasignadosDeDetalle(details);

  assert.equal(resultado.length, 2);
  assert.equal(resultado[0].id, 6);
  assert.equal(resultado[0].credencialUsername, 'sala-504');
  assert.equal(resultado[1].credencialDocenteId, null);
});

test('parseEquiposDesasignadosDeDetalle: un detalle ausente, nulo o malformado no revienta', () => {
  assert.deepEqual(parseEquiposDesasignadosDeDetalle(undefined), []);
  assert.deepEqual(parseEquiposDesasignadosDeDetalle(null), []);
  assert.deepEqual(parseEquiposDesasignadosDeDetalle({}), []);
  assert.deepEqual(parseEquiposDesasignadosDeDetalle({ equiposDesasignados: 'no-array' }), []);
  assert.deepEqual(parseEquiposDesasignadosDeDetalle({ equiposDesasignados: [null, 42, { id: 'no-numero' }] }), []);
});
