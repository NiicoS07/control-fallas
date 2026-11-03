import assert from 'node:assert/strict';
import test from 'node:test';
import {
  accionesDisponibles,
  evaluarCierreSolicitud,
  exigeDetalle,
  fallaAbiertaDe,
  necesitaCategoriaAlCerrar,
  puedeCerrarSolicitud,
  puedeEjecutarSolicitud,
  requiereComentarioAlCerrar,
} from '../src/lib/tickets/solicitud-ejecucion';

/**
 * Lógica pura de la ejecución de una SOLICITUD en la web (RF del ticket
 * "Solicitud: ejecución por equipo en la web"): qué botón ofrecer por
 * equipo, quién puede ejecutar o cerrar, y qué bloquea el cierre. Espejo a
 * propósito de `solicitud-command.ts` del servidor; estos tests fijan que
 * los dos lados sigan de acuerdo.
 */

test('exigeDetalle: solo CON_FALLA y OMITIDO lo piden', () => {
  assert.equal(exigeDetalle('CON_FALLA'), true);
  assert.equal(exigeDetalle('OMITIDO'), true);
  assert.equal(exigeDetalle('PENDIENTE'), false);
  assert.equal(exigeDetalle('APLICADO'), false);
});

test('puedeEjecutarSolicitud: solo el soporte asignado, nunca el admin ni sin sesión', () => {
  const ticket = { asignadoA: 'sop-1' };
  assert.equal(puedeEjecutarSolicitud({ id: 'sop-1', rol: 'SOPORTE_TECNICO' }, ticket), true);
  assert.equal(puedeEjecutarSolicitud({ id: 'admin-1', rol: 'ADMIN' }, ticket), false);
  assert.equal(puedeEjecutarSolicitud({ id: 'sop-2', rol: 'SOPORTE_TECNICO' }, ticket), false);
  assert.equal(puedeEjecutarSolicitud(undefined, ticket), false);
  assert.equal(puedeEjecutarSolicitud({ id: 'sop-1', rol: 'SOPORTE_TECNICO' }, { asignadoA: null }), false);
});

test('puedeCerrarSolicitud: admin siempre, soporte solo si es el asignado', () => {
  const ticket = { asignadoA: 'sop-1' };
  assert.equal(puedeCerrarSolicitud({ id: 'admin-1', rol: 'ADMIN' }, ticket), true);
  assert.equal(puedeCerrarSolicitud({ id: 'sop-1', rol: 'SOPORTE_TECNICO' }, ticket), true);
  assert.equal(puedeCerrarSolicitud({ id: 'sop-2', rol: 'SOPORTE_TECNICO' }, ticket), false);
  assert.equal(puedeCerrarSolicitud(undefined, ticket), false);
});

test('evaluarCierreSolicitud: PENDIENTE, CON_FALLA y null bloquean; OMITIDO no bloquea pero se cuenta', () => {
  const items = [
    { id: 1, equipoId: 10, resultado: 'PENDIENTE' as const },
    { id: 2, equipoId: 11, resultado: 'CON_FALLA' as const },
    { id: 3, equipoId: 12, resultado: 'APLICADO' as const },
    { id: 4, equipoId: 13, resultado: 'OMITIDO' as const },
    { id: 5, equipoId: 14, resultado: null },
  ];
  const { bloqueados, omitidos } = evaluarCierreSolicitud(items);
  assert.deepEqual(bloqueados.map((i) => i.id), [1, 2, 5]);
  assert.deepEqual(omitidos.map((i) => i.id), [4]);
});

test('requiereComentarioAlCerrar: solo cuando hay al menos un equipo omitido', () => {
  assert.equal(requiereComentarioAlCerrar([{ id: 1, equipoId: 1, resultado: 'APLICADO' }]), false);
  assert.equal(requiereComentarioAlCerrar([{ id: 1, equipoId: 1, resultado: 'OMITIDO' }]), true);
});

test('necesitaCategoriaAlCerrar: laboratorio sin categoria la exige; aula y laboratorio con categoria no', () => {
  assert.equal(necesitaCategoriaAlCerrar({ laboratorioId: 5, categoriaMantencionId: null }), true);
  assert.equal(necesitaCategoriaAlCerrar({ laboratorioId: 5, categoriaMantencionId: 2 }), false);
  assert.equal(necesitaCategoriaAlCerrar({ laboratorioId: null, categoriaMantencionId: null }), false);
});

test('accionesDisponibles: PENDIENTE (y sin resultado) ofrece marcar los tres resultados', () => {
  const esperado = ['APLICADO', 'CON_FALLA', 'OMITIDO'];
  assert.deepEqual(
    accionesDisponibles('PENDIENTE', false).map((a) => (a.tipo === 'resultado' ? a.resultado : a.tipo)),
    esperado,
  );
  assert.deepEqual(
    accionesDisponibles(null, false).map((a) => (a.tipo === 'resultado' ? a.resultado : a.tipo)),
    esperado,
  );
});

test('accionesDisponibles: CON_FALLA sin falla abierta ofrece reintentar, abrir falla u omitir', () => {
  const acciones = accionesDisponibles('CON_FALLA', false);
  assert.deepEqual(
    acciones.map((a) => (a.tipo === 'resultado' ? a.resultado : a.tipo)),
    ['PENDIENTE', 'abrirFalla', 'OMITIDO'],
  );
});

test('accionesDisponibles: CON_FALLA con una falla ya abierta no ofrece nada (el servidor la rechazaría)', () => {
  assert.deepEqual(accionesDisponibles('CON_FALLA', true), []);
});

test('accionesDisponibles: APLICADO y OMITIDO ya quedaron resueltos, sin acciones', () => {
  assert.deepEqual(accionesDisponibles('APLICADO', false), []);
  assert.deepEqual(accionesDisponibles('OMITIDO', false), []);
});

test('fallaAbiertaDe: encuentra la unica no terminal e ignora las cerradas/canceladas', () => {
  assert.equal(fallaAbiertaDe(undefined), null);
  assert.equal(fallaAbiertaDe([]), null);
  assert.equal(fallaAbiertaDe([{ id: 1, estado: 'CERRADO' }, { id: 2, estado: 'CANCELADO' }]), null);
  const abierta = { id: 3, estado: 'EN_REPARACION' };
  assert.deepEqual(fallaAbiertaDe([{ id: 1, estado: 'CERRADO' }, abierta]), abierta);
});
