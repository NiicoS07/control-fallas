import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  claveComentario,
  esComentarioPropio,
  fusionarComentarios,
  localesPendientes,
  mensajesNuevosDeOtros,
  ordenarComentarios,
} = require('../src/lib/tickets/chat') as typeof import('../src/lib/tickets/chat');

type Comentario = import('../src/lib/tickets/chat').ComentarioChat;

function comentario(overrides: Partial<Comentario> = {}): Comentario {
  return {
    id: overrides.id ?? 1,
    mensaje: overrides.mensaje ?? 'hola',
    autorId: overrides.autorId ?? 'usuario-soporte',
    autorNombre: overrides.autorNombre ?? 'soporte@inacap.cl',
    autorTipo: overrides.autorTipo ?? 'SOPORTE_TECNICO',
    createdAt: overrides.createdAt ?? '2026-10-10T12:00:00.000Z',
    pendiente: overrides.pendiente,
  };
}

test('ordena del más viejo al más nuevo y deja los optimistas al final', () => {
  const ordenados = ordenarComentarios([
    comentario({ id: 2, createdAt: '2026-10-10T12:05:00.000Z' }),
    comentario({ id: 'temp-1', createdAt: '2026-10-10T12:05:00.000Z', pendiente: true }),
    comentario({ id: 1, createdAt: '2026-10-10T12:00:00.000Z' }),
  ]);

  assert.deepEqual(ordenados.map(claveComentario), ['1', '2', 'temp-1']);
});

test('el comentario propio no se duplica cuando el refetch lo trae del servidor', () => {
  const delServidor = [comentario({ id: 7, mensaje: 'ya voy', createdAt: '2026-10-10T12:10:00.000Z' })];
  const locales = [
    comentario({ id: 7, mensaje: 'ya voy', createdAt: '2026-10-10T12:10:00.000Z', pendiente: false }),
  ];

  const fusionados = fusionarComentarios(delServidor, locales);

  assert.equal(fusionados.length, 1);
  // Ante el mismo id gana la copia del servidor.
  assert.equal(fusionados[0].pendiente, undefined);
  assert.deepEqual(localesPendientes(delServidor, locales), []);
});

test('el mensaje en vuelo se sigue viendo hasta que el servidor lo devuelve', () => {
  const delServidor = [comentario({ id: 7, createdAt: '2026-10-10T12:10:00.000Z' })];
  const locales = [
    comentario({ id: 'temp-99', mensaje: 'enviando', createdAt: '2026-10-10T12:11:00.000Z', pendiente: true }),
  ];

  const fusionados = fusionarComentarios(delServidor, locales);

  assert.deepEqual(fusionados.map(claveComentario), ['7', 'temp-99']);
  assert.deepEqual(localesPendientes(delServidor, locales).map(claveComentario), ['temp-99']);
});

test('solo avisa por mensajes nuevos de otra persona', () => {
  const mios = 'usuario-admin';
  const previos = new Set(['1']);
  const actuales = [
    comentario({ id: 1 }),
    comentario({ id: 2, autorId: mios, autorTipo: 'ADMIN' }),
    comentario({ id: 3, autorId: 'usuario-soporte' }),
    comentario({ id: 'temp-1', autorId: mios, pendiente: true }),
  ];

  assert.equal(mensajesNuevosDeOtros(previos, actuales, mios), 1);
  // Sin sesión cargada, el optimista propio sigue contando como propio.
  assert.equal(esComentarioPropio(comentario({ id: 'temp-2', autorId: null, pendiente: true }), null), true);
  assert.equal(esComentarioPropio(comentario({ id: 4, autorId: 'otro' }), mios), false);
});
