const assert = require('node:assert/strict');
const test = require('node:test');

const { validateTicketCreateBody } = require('../src/main/ticketCreateValidation.ts');

function assertInvalid(body) {
  assert.throws(() => validateTicketCreateBody(body), /INVALID_INPUT/);
}

function assertValid(body) {
  assert.doesNotThrow(() => validateTicketCreateBody(body));
}

// Bodies reales que ya manda el escritorio hoy: no deben romperse (regresion
// cero sobre el flujo de reportar una falla).
test('acepta el body real de reportar una falla (modo individual)', () => {
  assertValid({ equipos: [{ equipoId: 7, tipoFallaId: 3, descripcion: 'No prende' }], tipo: 'FALLA', prioridad: 'MEDIA' });
});

test('acepta el body real de reportar fallas (modo multiple, con titulo y descripcionGeneral)', () => {
  assertValid({
    equipos: [
      { equipoId: 7, tipoFallaId: 3, descripcion: 'No prende' },
      { equipoId: 8, tipoFallaId: null, descripcion: 'Pantalla rota' },
    ],
    titulo: 'Sesion del laboratorio 503',
    descripcionGeneral: 'Varios equipos con fallas',
    tipo: 'FALLA',
    prioridad: 'ALTA',
  });
});

// Bodies reales que manda SolicitudModal.
test('acepta el body real de una solicitud con alcance de espacio completo, sin equipos', () => {
  assertValid({ tipo: 'SOLICITUD', titulo: 'Instalar AlmaLinux', descripcionGeneral: 'Reemplazar la VM', alcanceEspacioCompleto: true });
});

test('acepta el body real de una solicitud con equipos concretos, sin tipoFallaId ni descripcion por equipo', () => {
  assertValid({ tipo: 'SOLICITUD', titulo: 'Instalar AlmaLinux', descripcionGeneral: 'Reemplazar la VM', equipos: [{ equipoId: 3 }, { equipoId: 5 }] });
});

test('acepta un body vacio (compatibilidad: el servidor es quien decide que es obligatorio)', () => {
  assertValid({});
});

// Bodies hostiles.
test('rechaza un tipo de reporte desconocido', () => {
  assertInvalid({ tipo: 'OTRA_COSA' });
  assertInvalid({ tipo: 'MANTENCION' });
  assertInvalid({ tipo: 'falla' }); // minusculas: no es uno de los tres valores exactos
  assertInvalid({ tipo: 123 });
  assertInvalid({ tipo: null });
  assertInvalid({ tipo: ['FALLA'] });
});

test('rechaza titulo/descripcionGeneral/prioridad con el tipo incorrecto', () => {
  assertInvalid({ titulo: 123 });
  assertInvalid({ titulo: { toString: () => 'x' } });
  assertInvalid({ descripcionGeneral: ['no'] });
  assertInvalid({ prioridad: 5 });
});

test('rechaza alcanceEspacioCompleto que no es boolean', () => {
  assertInvalid({ alcanceEspacioCompleto: 'true' });
  assertInvalid({ alcanceEspacioCompleto: 1 });
});

test('rechaza categoriaMantencionId que no es number ni null', () => {
  assertInvalid({ categoriaMantencionId: '3' });
  assertValid({ categoriaMantencionId: null });
  assertValid({ categoriaMantencionId: 3 });
});

test('rechaza una clave fuera de la lista conocida (forma cerrada del body)', () => {
  assertInvalid({ tipo: 'FALLA', extra: 'no deberia estar aqui' });
  assertInvalid({ fetch: 'no' });
});

test('rechaza equipos que no es un arreglo', () => {
  assertInvalid({ equipos: 'no-es-arreglo' });
  assertInvalid({ equipos: { equipoId: 1 } });
});

test('rechaza un item de equipos sin equipoId numerico, o con tipoFallaId/descripcion de otro tipo', () => {
  assertInvalid({ equipos: [{ equipoId: '7' }] });
  assertInvalid({ equipos: [{}] });
  assertInvalid({ equipos: [null] });
  assertInvalid({ equipos: [{ equipoId: 7, tipoFallaId: 'no-es-numero' }] });
  assertInvalid({ equipos: [{ equipoId: 7, descripcion: 123 }] });
  assertValid({ equipos: [{ equipoId: 7, tipoFallaId: null }] });
});

test('rechaza un body que no es un objeto plano', () => {
  assertInvalid(null);
  assertInvalid(undefined);
  assertInvalid([]);
  assertInvalid('texto');
  assertInvalid(42);
});
