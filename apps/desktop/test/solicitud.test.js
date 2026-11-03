const assert = require('node:assert/strict');
const test = require('node:test');

const { solicitudFormEsValido, construirBodySolicitud } = require('../src/renderer/lib/solicitudForm.ts');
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

test('describirErrorCrearSolicitud: prefiere el mensaje del servidor (apiMessage) sobre el codigo crudo', () => {
  const resultado = describirErrorCrearSolicitud({ code: 'BAD_REQUEST', apiMessage: 'La solicitud necesita un título' });
  assert.equal(resultado.mensaje, 'La solicitud necesita un título');
  assert.equal(resultado.code, 'BAD_REQUEST');
});

test('describirErrorCrearSolicitud: sin apiMessage, cae a un texto generico con el codigo visible', () => {
  const resultado = describirErrorCrearSolicitud({ code: 'FORBIDDEN' });
  assert.equal(resultado.mensaje, 'Error al enviar la solicitud (FORBIDDEN)');
});

test('describirErrorCrearSolicitud: sin code ni apiMessage, texto generico sin codigo', () => {
  const resultado = describirErrorCrearSolicitud(undefined);
  assert.equal(resultado.mensaje, 'Error al enviar la solicitud');
  assert.equal(resultado.code, undefined);
});
