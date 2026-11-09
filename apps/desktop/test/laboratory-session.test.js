const assert = require('node:assert/strict');
const test = require('node:test');
const { laboratorioIdDeSesion } = require('../src/renderer/lib/desktopLaboratory.ts');
const { describirErrorLaboratorio } = require('../src/renderer/lib/labDetailErrors.ts');
const { describirErrorCrearTicket } = require('../src/renderer/lib/ticketCreateErrors.ts');

test('an empty laboratory opens from the credential without any teacher PC', () => {
  assert.equal(laboratorioIdDeSesion({ laboratorioId: 401, equiposAsignados: [] }), 401);
  assert.equal(laboratorioIdDeSesion({ laboratorio: { id: 402 } }), 402);
  assert.equal(laboratorioIdDeSesion({ laboratorioId: 403, equiposAsignados: [{ laboratorio: { id: 999 } }] }), 403);
  assert.equal(laboratorioIdDeSesion({ equiposAsignados: [{ laboratorio: { id: 999 } }] }), null);
});

test('an orphan credential explains laboratory assignment for map and ticket errors', () => {
  assert.match(describirErrorLaboratorio('CREDENCIAL_SIN_LABORATORIO'), /laboratorio asignado/);
  assert.match(describirErrorCrearTicket({ code: 'CREDENCIAL_SIN_LABORATORIO' }).mensaje, /laboratorio asignado/);
});
