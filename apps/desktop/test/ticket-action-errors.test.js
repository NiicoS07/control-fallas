const assert = require('node:assert/strict');
const test = require('node:test');
const { describirErrorAccionTicket, puedeActuarEnTicket, puedeCancelarTicket } = require('../src/renderer/lib/ticketActionErrors.ts');

test('editar/cancelar: credencial reportante puede actuar en ticket pendiente sin asignar', () => {
  assert.deepEqual(puedeActuarEnTicket({ reportadoPor: 'cred-1', estado: 'PENDIENTE' }, 'cred-1'), { allowed: true });
});

test('editar/cancelar: bloquea asignados e incluye el nombre de soporte', () => {
  const decision = puedeActuarEnTicket({ reportadoPor: 'cred-1', asignadoA: 'user-1', asignadoANombre: 'Soporte Uno', estado: 'PENDIENTE' }, 'cred-1');
  assert.equal(decision.allowed, false);
  assert.match(decision.reason, /Soporte Uno/);
  assert.match(decision.reason, /chat/);
});

test('editar/cancelar: bloquea estados cerrados/cancelados y otra credencial', () => {
  for (const estado of ['CERRADO', 'CANCELADO']) {
    assert.equal(puedeActuarEnTicket({ reportadoPor: 'cred-1', estado }, 'cred-1').allowed, false);
  }
  assert.equal(puedeActuarEnTicket({ reportadoPor: 'cred-2', estado: 'PENDIENTE' }, 'cred-1').allowed, false);
});

test('cancelar: el servidor solo admite tickets pendientes', () => {
  assert.deepEqual(puedeCancelarTicket({ reportadoPor: 'cred-1', estado: 'PENDIENTE' }, 'cred-1'), { allowed: true });
  const decision = puedeCancelarTicket({ reportadoPor: 'cred-1', estado: 'REPARADO' }, 'cred-1');
  assert.equal(decision.allowed, false);
  assert.match(decision.reason, /pendiente/);
});

test('editar solicitud: una solicitud asignada tampoco permite acciones de la credencial', () => {
  assert.equal(puedeActuarEnTicket({ reportadoPor: 'cred-1', asignadoA: 'soporte-1', estado: 'PENDIENTE' }, 'cred-1').allowed, false);
});

test('errores de API se traducen sin exponer códigos internos', () => {
  assert.equal(describirErrorAccionTicket({ code: 'FORBIDDEN', status: 403 }), 'No tienes permiso para esta acción.');
  assert.equal(describirErrorAccionTicket({ code: 'CONFLICT', status: 409, apiMessage: 'El ticket no admite edicion' }), 'El ticket no admite edicion');
  assert.match(describirErrorAccionTicket({ code: 'NOT_FOUND', status: 404 }), /No se encontró/);
  assert.match(describirErrorAccionTicket({ code: 'BAD_REQUEST', status: 400 }), /Revisa los datos/);
  assert.match(describirErrorAccionTicket({ code: 'AUTH_REQUIRED', status: 401 }), /sesión/);
  assert.equal(describirErrorAccionTicket({ code: 'SERVER_UNAVAILABLE' }), 'No se pudo conectar con el servidor');
  assert.equal(describirErrorAccionTicket({ code: 'CREDENCIAL_SIN_LABORATORIO' }), 'Esta credencial no tiene laboratorio asignado. Avisa al administrador.');
  const generic = describirErrorAccionTicket({ code: 'SOME_INTERNAL_CODE' });
  assert.doesNotMatch(generic, /SOME_INTERNAL_CODE/);
});
