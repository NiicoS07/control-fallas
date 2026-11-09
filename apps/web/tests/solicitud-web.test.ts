import assert from 'node:assert/strict';
import test from 'node:test';
import {
  accionesDisponibles,
  evaluarCierreSolicitud,
  exigeDetalle,
  fallaAbiertaDe,
  muestraAvisoExcepciones,
  muestraBotonReabrir,
  necesitaCategoriaAlCerrar,
  puedeCerrarSolicitud,
  puedeEjecutarSolicitud,
  puedeReabrirSolicitud,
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

test('accionesDisponibles: con una falla ya abierta no ofrece nada, sea cual sea el resultado actual', () => {
  // El caso que lo exige: la solicitud se cierra con el equipo CON_FALLA y su
  // falla enlazada abierta; alguien reabre esa falla y, por separado, la
  // solicitud (que repone el equipo a PENDIENTE sin tocar la falla). El
  // servidor sigue rechazando con 409 cualquier resultado que no sea
  // CON_FALLA mientras la falla enlazada este abierta.
  assert.deepEqual(accionesDisponibles('CON_FALLA', true), []);
  assert.deepEqual(accionesDisponibles('PENDIENTE', true), []);
  assert.deepEqual(accionesDisponibles(null, true), []);
});

test('accionesDisponibles: sin falla abierta, PENDIENTE ofrece marcar como antes (regresion)', () => {
  assert.deepEqual(
    accionesDisponibles('PENDIENTE', false).map((a) => (a.tipo === 'resultado' ? a.resultado : a.tipo)),
    ['APLICADO', 'CON_FALLA', 'OMITIDO'],
  );
});

test('accionesDisponibles: APLICADO y OMITIDO ya quedaron resueltos, sin acciones', () => {
  assert.deepEqual(accionesDisponibles('APLICADO', false), []);
  assert.deepEqual(accionesDisponibles('OMITIDO', false), []);
});

test('puedeReabrirSolicitud: admin siempre, soporte solo si es el asignado, nunca la credencial', () => {
  const ticket = { asignadoA: 'sop-1' };
  assert.equal(puedeReabrirSolicitud({ id: 'admin-1', rol: 'ADMIN' }, ticket), true);
  assert.equal(puedeReabrirSolicitud({ id: 'sop-1', rol: 'SOPORTE_TECNICO' }, ticket), true);
  assert.equal(puedeReabrirSolicitud({ id: 'sop-2', rol: 'SOPORTE_TECNICO' }, ticket), false);
  assert.equal(puedeReabrirSolicitud({ id: 'doc-1', rol: undefined }, ticket), false);
  assert.equal(puedeReabrirSolicitud(undefined, ticket), false);
});

test('muestraBotonReabrir: solo en una SOLICITUD cerrada, y solo admin o soporte asignado la ven', () => {
  const admin = { id: 'admin-1', rol: 'ADMIN' };
  const asignado = { id: 'sop-1', rol: 'SOPORTE_TECNICO' };
  const ajeno = { id: 'sop-2', rol: 'SOPORTE_TECNICO' };
  const credencial = { id: 'cred-1', rol: undefined };

  const solicitudCerrada = { tipo: 'SOLICITUD', estado: 'CERRADO', asignadoA: 'sop-1' };
  assert.equal(muestraBotonReabrir(solicitudCerrada, admin), true);
  assert.equal(muestraBotonReabrir(solicitudCerrada, asignado), true);
  assert.equal(muestraBotonReabrir(solicitudCerrada, ajeno), false);
  assert.equal(muestraBotonReabrir(solicitudCerrada, credencial), false);

  // No cerrada: sin boton, aunque sea el soporte asignado o el admin.
  const solicitudAbierta = { tipo: 'SOLICITUD', estado: 'EN_REVISION', asignadoA: 'sop-1' };
  assert.equal(muestraBotonReabrir(solicitudAbierta, admin), false);
  assert.equal(muestraBotonReabrir(solicitudAbierta, asignado), false);

  // Regresion cero: una FALLA cerrada no muestra este boton (se reabre distinto).
  const fallaCerrada = { tipo: 'FALLA', estado: 'CERRADO', asignadoA: 'sop-1' };
  assert.equal(muestraBotonReabrir(fallaCerrada, admin), false);
  assert.equal(muestraBotonReabrir(fallaCerrada, asignado), false);
});

test('muestraAvisoExcepciones: solo con la solicitud cerrada y marcada con excepciones', () => {
  assert.equal(muestraAvisoExcepciones({ estado: 'CERRADO', cerradoConExcepciones: true }), true);
  assert.equal(muestraAvisoExcepciones({ estado: 'CERRADO', cerradoConExcepciones: false }), false);
  assert.equal(muestraAvisoExcepciones({ estado: 'CERRADO' }), false);
  assert.equal(muestraAvisoExcepciones({ estado: 'EN_REVISION', cerradoConExcepciones: true }), false);
});

test('fallaAbiertaDe: encuentra la unica no terminal e ignora las cerradas/canceladas', () => {
  assert.equal(fallaAbiertaDe(undefined), null);
  assert.equal(fallaAbiertaDe([]), null);
  assert.equal(fallaAbiertaDe([{ id: 1, estado: 'CERRADO' }, { id: 2, estado: 'CANCELADO' }]), null);
  const abierta = { id: 3, estado: 'EN_REPARACION' };
  assert.deepEqual(fallaAbiertaDe([{ id: 1, estado: 'CERRADO' }, abierta]), abierta);
});


test('solicitud convertida nunca ofrece ejecución, cierre ni reapertura aunque el estado se altere', () => {
  const usuario = { id: 'sop-1', rol: 'SOPORTE_TECNICO' };
  for (const estado of ['PENDIENTE', 'EN_REVISION', 'CERRADO']) {
    const ticket = { tipo: 'SOLICITUD', estado, asignadoA: 'sop-1', mantencionesDerivadas: [{ id: 123 }] };
    assert.equal(puedeEjecutarSolicitud(usuario, ticket), false);
    assert.equal(puedeCerrarSolicitud(usuario, ticket), false);
    assert.equal(puedeCerrarSolicitud({ id: 'admin', rol: 'ADMIN' }, ticket), false);
    assert.equal(muestraBotonReabrir(ticket, usuario), false);
    assert.equal(muestraBotonReabrir(ticket, { id: 'admin', rol: 'ADMIN' }), false);
  }
});
