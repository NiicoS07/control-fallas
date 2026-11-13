const assert = require('node:assert/strict');
const test = require('node:test');

const { solicitudFormEsValido, construirBodySolicitud, seleccionCubreLaboratorio } = require('../src/renderer/lib/solicitudForm.ts');
const { idsEquiposSeleccionablesMiniPlano } = require('../src/renderer/lib/miniplano.ts');
const { describirErrorCrearSolicitud } = require('../src/renderer/lib/solicitudErrors.ts');

function estado(overrides = {}) {
  return {
    titulo: 'Instalar AlmaLinux',
    descripcionGeneral: 'Reemplazar la VM de Linux por AlmaLinux 9',
    alcanceEspacioCompleto: false,
    equiposSeleccionados: [],
    ...overrides,
  };
}

test('solicitudFormEsValido: exige titulo y descripcion no vacios', () => {
  assert.equal(solicitudFormEsValido(estado({ titulo: '', alcanceEspacioCompleto: true })), false);
  assert.equal(solicitudFormEsValido(estado({ titulo: '   ', alcanceEspacioCompleto: true })), false);
  assert.equal(solicitudFormEsValido(estado({ descripcionGeneral: '', alcanceEspacioCompleto: true })), false);
});

test('solicitudFormEsValido: con titulo y descripcion, exige al menos un alcance (espacio completo o equipos)', () => {
  assert.equal(solicitudFormEsValido(estado()), false);
  assert.equal(solicitudFormEsValido(estado({ alcanceEspacioCompleto: true })), true);
  assert.equal(solicitudFormEsValido(estado({ equiposSeleccionados: [7] })), true);
  assert.equal(solicitudFormEsValido(estado({ alcanceEspacioCompleto: true, equiposSeleccionados: [7, 8] })), true);
});

test('construirBodySolicitud: siempre manda tipo SOLICITUD y recorta titulo/descripcion', () => {
  const body = construirBodySolicitud(estado({ titulo: '  Instalar AlmaLinux  ', descripcionGeneral: '  motivo  ', alcanceEspacioCompleto: true }));
  assert.equal(body.tipo, 'SOLICITUD');
  assert.equal(body.titulo, 'Instalar AlmaLinux');
  assert.equal(body.descripcionGeneral, 'motivo');
});

test('construirBodySolicitud: no manda alcanceEspacioCompleto cuando es false, ni equipos cuando no se eligio ninguno', () => {
  const body = construirBodySolicitud(estado({ alcanceEspacioCompleto: true, equiposSeleccionados: [] }));
  assert.equal('equipos' in body, false);
  assert.equal(body.alcanceEspacioCompleto, true);

  const soloEquipos = construirBodySolicitud(estado({ alcanceEspacioCompleto: false, equiposSeleccionados: [3, 5] }));
  assert.equal('alcanceEspacioCompleto' in soloEquipos, false);
  assert.deepEqual(soloEquipos.equipos, [{ equipoId: 3 }, { equipoId: 5 }]);
});

test('MiniPlano de solicitud: solo incluye equipos seleccionables y detecta selección de todo el laboratorio', () => {
  const layout = [[
    { type: 'ESTUDIANTE', equipoId: 1, equipo: { id: 1, estadoOperativo: 'ACTIVO' } },
    { type: 'ESTUDIANTE', equipoId: 2, equipo: { id: 2, estadoOperativo: 'DADO_BAJA' } },
    { type: 'ESTUDIANTE', equipoId: 3, equipo: { id: 3, estadoOperativo: 'ACTIVO' } },
  ]];
  const available = idsEquiposSeleccionablesMiniPlano(layout);
  assert.deepEqual(available, [1, 3]);
  assert.equal(seleccionCubreLaboratorio([1], available), false);
  assert.equal(seleccionCubreLaboratorio([1, 3], available), true);
  assert.equal(seleccionCubreLaboratorio([], []), false);
});

test('describirErrorCrearSolicitud: prefiere el mensaje del servidor (apiMessage) sobre el codigo crudo', () => {
  const resultado = describirErrorCrearSolicitud({ code: 'BAD_REQUEST', apiMessage: 'La solicitud necesita un título' });
  assert.equal(resultado.mensaje, 'La solicitud necesita un título');
  assert.equal(resultado.code, 'BAD_REQUEST');
});

// Revision fria, hallazgo 1: sin apiMessage (red caida, error inesperado del
// main process) nunca se muestra el codigo crudo en el mensaje.
test('describirErrorCrearSolicitud: sin apiMessage y sin traduccion propia, texto generico SIN el codigo visible', () => {
  for (const code of ['FORBIDDEN', 'AUTH_REQUIRED', 'INVALID_INPUT', 'INTERNAL_ERROR', 'NOT_FOUND']) {
    const resultado = describirErrorCrearSolicitud({ code });
    assert.doesNotMatch(resultado.mensaje, new RegExp(code));
    assert.doesNotMatch(resultado.mensaje, /\(.*_.*\)/); // ningun "(CODIGO_EN_MAYUSCULAS)"
    assert.ok(resultado.mensaje.length > 0);
    assert.equal(resultado.code, code); // el code se conserva para debugging, pero no se muestra
  }
});

test('describirErrorCrearSolicitud: sin code ni apiMessage, el mismo texto generico sin codigo', () => {
  const resultado = describirErrorCrearSolicitud(undefined);
  assert.equal(resultado.mensaje, 'No se pudo enviar la solicitud. Verifica tu conexión e inténtalo de nuevo.');
  assert.equal(resultado.code, undefined);
});

test('describirErrorCrearSolicitud: CREDENCIAL_SIN_EQUIPO y WRITE_CONFLICT sin apiMessage reusan la traduccion de ticketCreateErrors', () => {
  assert.equal(
    describirErrorCrearSolicitud({ code: 'CREDENCIAL_SIN_EQUIPO' }).mensaje,
    'Esta sala no tiene un equipo asignado. Avisa al administrador.',
  );
  assert.match(describirErrorCrearSolicitud({ code: 'WRITE_CONFLICT' }).mensaje, /recibiendo muchos reportes/);
});
