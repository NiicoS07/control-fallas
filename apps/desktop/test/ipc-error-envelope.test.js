const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const { toRendererError, IpcInvokeError } = require('../src/renderer/lib/ipc.ts');
const { describirErrorCrearTicket, estadoTicketLabel } = require('../src/renderer/lib/ticketCreateErrors.ts');
const { describirErrorLaboratorio } = require('../src/renderer/lib/labDetailErrors.ts');

const root = path.resolve(__dirname, '..');

test('main.ts nunca rechaza la promesa de control-fallas:invoke: siempre resuelve, con el error marcado si falló', () => {
  const main = readFileSync(path.join(root, 'src/main/main.ts'), 'utf8');
  assert.match(main, /ipcMain\.handle\('control-fallas:invoke', async[\s\S]*?try\s*\{\s*return await handleInvoke/);
  assert.match(main, /catch \(error\) \{\s*return ipcErrorEnvelope\(error\);/);
  assert.match(main, /__ipcError: true/);
});

test('toRendererError no toca un resultado exitoso (ni objetos ni null)', () => {
  assert.equal(toRendererError({ id: 1 }), null);
  assert.equal(toRendererError(null), null);
  assert.equal(toRendererError('CONFLICT'), null); // un code-string suelto no es el objeto marcado
});

test('toRendererError convierte el objeto marcado del main process en una excepcion con code/status/details', () => {
  const error = toRendererError({ __ipcError: true, code: 'EQUIPO_CON_TICKET_ACTIVO', status: 409, message: 'Uno o mas equipos ya tienen un ticket activo', details: { equipos: [] } });
  assert.ok(error instanceof IpcInvokeError);
  assert.ok(error instanceof Error);
  // `message` sigue siendo el code: todo el codigo existente (ReporteFallaModal,
  // EditTicketModal, LoginScreen, etc.) ya revisa `err.message` esperando eso.
  assert.equal(error.message, 'EQUIPO_CON_TICKET_ACTIVO');
  assert.equal(error.code, 'EQUIPO_CON_TICKET_ACTIVO');
  assert.equal(error.status, 409);
  assert.deepEqual(error.details, { equipos: [] });
});

test('describirErrorCrearTicket: un solo equipo en conflicto nombra el ticket y su estado', () => {
  const resultado = describirErrorCrearTicket({
    code: 'EQUIPO_CON_TICKET_ACTIVO',
    details: { equipos: [{ equipoId: 7, equipoNombre: 'PC · ABC123', ticketId: 313, estado: 'PENDIENTE', editable: true }] },
  });
  assert.match(resultado.mensaje, /PC · ABC123/);
  assert.match(resultado.mensaje, /#313/);
  assert.match(resultado.mensaje, /Pendiente/);
  assert.equal(resultado.conflictos?.length, 1);
  assert.equal(resultado.conflictos?.[0].editable, true);
});

test('describirErrorCrearTicket: varios equipos en conflicto no nombran ninguno en el mensaje principal (la lista va aparte)', () => {
  const resultado = describirErrorCrearTicket({
    code: 'EQUIPO_CON_TICKET_ACTIVO',
    details: { equipos: [
      { equipoId: 1, equipoNombre: 'PC A', ticketId: 10, estado: 'PENDIENTE', editable: true },
      { equipoId: 2, equipoNombre: 'PC B', ticketId: 11, estado: 'EN_REVISION', editable: false },
    ] },
  });
  assert.match(resultado.mensaje, /2 de los equipos/);
  assert.equal(resultado.conflictos?.length, 2);
  assert.equal(resultado.conflictos?.[1].editable, false);
});

test('describirErrorCrearTicket: WRITE_CONFLICT y CONFLICT mantienen su traduccion de siempre, sin conflictos', () => {
  assert.match(describirErrorCrearTicket({ code: 'WRITE_CONFLICT' }).mensaje, /recibiendo muchos reportes/);
  assert.match(describirErrorCrearTicket({ code: 'CONFLICT' }).mensaje, /ya tiene un reporte activo/);
  assert.equal(describirErrorCrearTicket({ code: 'WRITE_CONFLICT' }).conflictos, undefined);
});

test('describirErrorCrearTicket: un codigo sin traduccion muestra el codigo limpio, nunca el texto de Electron', () => {
  const resultado = describirErrorCrearTicket({ code: 'BAD_REQUEST' });
  assert.equal(resultado.mensaje, 'Error al enviar el reporte (BAD_REQUEST)');
  assert.doesNotMatch(resultado.mensaje, /Error invoking remote method/);
});

test('estadoTicketLabel traduce los tres estados activos y deja pasar uno desconocido tal cual', () => {
  assert.equal(estadoTicketLabel('PENDIENTE'), 'Pendiente');
  assert.equal(estadoTicketLabel('EN_REVISION'), 'En revisión');
  assert.equal(estadoTicketLabel('REPARADO'), 'Reparado');
  assert.equal(estadoTicketLabel('ALGO_NUEVO'), 'ALGO_NUEVO');
});

// Ticket "layout-guardado-no-desasigna": una credencial de sala sin ningun
// equipo con espacio (sin equipo, o el equipo quedo sin laboratorio/aula) ya
// no muestra el FORBIDDEN crudo del servidor.
test('describirErrorCrearTicket: CREDENCIAL_SIN_EQUIPO muestra el mensaje claro, no el codigo crudo', () => {
  const resultado = describirErrorCrearTicket({ code: 'CREDENCIAL_SIN_EQUIPO' });
  assert.equal(resultado.mensaje, 'Esta sala no tiene un equipo asignado. Avisa al administrador.');
  assert.equal(resultado.conflictos, undefined);
});

test('describirErrorLaboratorio: CREDENCIAL_SIN_EQUIPO tiene su propio mensaje', () => {
  assert.equal(describirErrorLaboratorio('CREDENCIAL_SIN_EQUIPO'), 'Esta sala no tiene un equipo asignado. Avisa al administrador.');
});

test('describirErrorLaboratorio: cualquier otro codigo (FORBIDDEN real, NOT_FOUND, etc.) mantiene un texto generico con el codigo visible', () => {
  assert.equal(describirErrorLaboratorio('FORBIDDEN'), 'No se pudo cargar el laboratorio (FORBIDDEN)');
  assert.equal(describirErrorLaboratorio('NOT_FOUND'), 'No se pudo cargar el laboratorio (NOT_FOUND)');
  assert.equal(describirErrorLaboratorio(undefined), 'No se pudo cargar el laboratorio.');
});
