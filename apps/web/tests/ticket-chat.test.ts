import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  claveComentario,
  esComentarioDeSistema,
  esComentarioPropio,
  fusionarComentarios,
  idMaximo,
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
    autorNombre: overrides.autorNombre ?? 'soporte@inacap.example.test',
    autorTipo: overrides.autorTipo ?? 'SOPORTE_TECNICO',
    createdAt: overrides.createdAt ?? '2026-10-10T12:00:00.000Z',
    pendiente: overrides.pendiente,
    fallo: overrides.fallo,
    desdeId: overrides.desdeId,
    esSistema: overrides.esSistema,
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

test('el refetch gana a la respuesta del POST y el mensaje propio igual se ve una sola vez', () => {
  // Hallazgo 5 de la revisión: el frame del worker llega antes que la respuesta
  // del POST, así que la burbuja en vuelo todavía tiene un id temporal cuando
  // el servidor ya devuelve el comentario real.
  const miId = 'usuario-admin';
  const enVuelo = comentario({
    id: 'temp-500',
    mensaje: '  voy en camino  ',
    autorId: miId,
    pendiente: true,
    desdeId: 7,
  });
  const delServidor = [
    comentario({ id: 7, mensaje: 'otra cosa', autorId: miId }),
    comentario({ id: 8, mensaje: 'voy en camino', autorId: miId, createdAt: '2026-10-10T12:20:00.000Z' }),
  ];

  const fusionados = fusionarComentarios(delServidor, [enVuelo]);

  assert.deepEqual(fusionados.map(claveComentario), ['7', '8']);
  assert.deepEqual(localesPendientes(delServidor, [enVuelo]), []);
});

test('dos mensajes idénticos legítimos no se tapan entre sí', () => {
  const miId = 'usuario-admin';
  // El "ok" viejo ya estaba en pantalla cuando se escribió el segundo, así que
  // `desdeId` lo deja fuera del emparejamiento y la burbuja sigue a la vista.
  const delServidor = [comentario({ id: 4, mensaje: 'ok', autorId: miId })];
  const segundoOk = comentario({
    id: 'temp-600',
    mensaje: 'ok',
    autorId: miId,
    fallo: true,
    desdeId: 4,
  });

  assert.deepEqual(localesPendientes(delServidor, [segundoOk]).map(claveComentario), ['temp-600']);

  // Y cuando el servidor por fin lo devuelve (id mayor), se reconcilia.
  const conAmbos = [...delServidor, comentario({ id: 5, mensaje: 'ok', autorId: miId })];
  assert.deepEqual(localesPendientes(conAmbos, [segundoOk]), []);
});

test('una burbuja fallida se mantiene para reintentarla', () => {
  const fallida = comentario({ id: 'temp-700', mensaje: 'se cayó la red', fallo: true, desdeId: 0 });
  const fusionados = fusionarComentarios([], [fallida]);

  assert.deepEqual(fusionados.map(claveComentario), ['temp-700']);
  assert.equal(esComentarioPropio(fallida, null), true);
});

test('idMaximo ignora los ids temporales', () => {
  assert.equal(idMaximo([comentario({ id: 3 }), comentario({ id: 'temp-1' }), comentario({ id: 9 })]), 9);
  assert.equal(idMaximo([]), 0);
});

test('reconoce los avisos de sistema que escriben las rutas de tickets', () => {
  const sistema = [
    'soporte01@inacap.example.test tomo este ticket.',
    'soporte01@inacap.example.test libero este ticket.',
    '[Cancelacion] Ya no corresponde',
    '[Edicion] Ticket actualizado',
    '[Reapertura] El problema persiste',
    '[Cierre] Se reemplazó el cable',
  ];
  for (const mensaje of sistema) {
    assert.equal(esComentarioDeSistema({ mensaje }), true, mensaje);
  }

  const conversacion = ['hola, voy en camino', 'el proyector tomo mucho polvo', '¿lo cierro?'];
  for (const mensaje of conversacion) {
    assert.equal(esComentarioDeSistema({ mensaje }), false, mensaje);
  }
});

test('la columna esSistema manda sobre la heuristica de texto cuando viene', () => {
  // Un mensaje humano que por casualidad empieza igual que un aviso de
  // sistema: la columna real (false) dice que no lo es, y ya no se cae a la
  // heuristica de texto.
  assert.equal(
    esComentarioDeSistema({ mensaje: '[Cierre] del contrato de arriendo', esSistema: false }),
    false,
  );
  // Y al reves: si el backend ya marco esSistema=true, se respeta aunque el
  // texto no calce con ningun patron conocido.
  assert.equal(esComentarioDeSistema({ mensaje: 'aviso nuevo sin formato', esSistema: true }), true);
  // Sin el campo (datos locales, o un comentario que vino de un cliente
  // viejo), se mantiene el respaldo de la heuristica de texto.
  assert.equal(esComentarioDeSistema({ mensaje: '[Cierre] se reemplazo el cable' }), true);
  assert.equal(esComentarioDeSistema({ mensaje: 'hola, como estas' }), false);
});

test('solo avisa por mensajes nuevos de otra persona', () => {
  const mios = 'usuario-admin';
  const previos = new Set(['1']);
  const actuales = [
    comentario({ id: 1 }),
    comentario({ id: 2, autorId: mios, autorTipo: 'ADMIN' }),
    comentario({ id: 3, autorId: 'usuario-soporte' }),
    comentario({ id: 'temp-1', autorId: mios, pendiente: true }),
    // Un aviso de sistema no interrumpe la lectura.
    comentario({ id: 4, mensaje: '[Cierre] listo', autorId: 'usuario-soporte' }),
  ];

  assert.equal(mensajesNuevosDeOtros(previos, actuales, mios), 1);
  // Sin sesión cargada, el optimista propio sigue contando como propio.
  assert.equal(esComentarioPropio(comentario({ id: 'temp-2', autorId: null, pendiente: true }), null), true);
  assert.equal(esComentarioPropio(comentario({ id: 4, autorId: 'otro' }), mios), false);
});

// Contrato a nivel de fuente, al estilo de `auth-contract.test.ts`: la regla
// vive dentro de una transacción con Prisma, así que no se puede ejercitar sin
// Postgres, pero sí se puede fijar su forma.
test('la ruta de comentarios rechaza un ticket cerrado o cancelado antes de escribir', () => {
  const source = readFileSync(
    new URL('../src/app/api/tickets/[id]/comentarios/route.ts', import.meta.url),
    'utf8',
  );

  const guard = source.indexOf("409, 'TICKET_CLOSED'");
  const creacion = source.indexOf('tx.comentarioTicket.create');
  const cargaDelTicket = source.indexOf('loadTicketForCommand(');

  assert.notEqual(guard, -1, 'debe rechazar con el código TICKET_CLOSED');
  assert.match(source, /ticket\.estado === 'CERRADO' \|\| ticket\.estado === 'CANCELADO'/);
  assert.ok(cargaDelTicket < guard, 'el estado se valida sobre el ticket leído en la transacción');
  assert.ok(guard < creacion, 'el rechazo va antes de crear el comentario');
});

// Ancladas a la llamada `comentarioTicket.create({ ... })` en si, no al string
// suelto en cualquier parte del archivo: así no pasarían si `esSistema` quedara
// en un comentario o en código muerto sin que el `create` real lo escriba.
const ESCRIBE_ES_SISTEMA_TRUE = /comentarioTicket\.create\(\{[\s\S]*?esSistema:\s*true/;
const ESCRIBE_ES_SISTEMA_FALSE = /comentarioTicket\.create\(\{[\s\S]*?esSistema:\s*false/;

test('cada ruta productora de avisos escribe esSistema: true en su comentarioTicket.create, y la ruta humana escribe false', () => {
  for (const ruta of ['asignar', 'cancelar', 'close', 'editar', 'liberar', 'reabrir']) {
    const source = readFileSync(
      new URL(`../src/app/api/tickets/[id]/${ruta}/route.ts`, import.meta.url),
      'utf8',
    );
    assert.match(source, ESCRIBE_ES_SISTEMA_TRUE, `${ruta} debe escribir esSistema: true dentro de su comentarioTicket.create`);
  }

  const comentariosSource = readFileSync(
    new URL('../src/app/api/tickets/[id]/comentarios/route.ts', import.meta.url),
    'utf8',
  );
  assert.match(comentariosSource, ESCRIBE_ES_SISTEMA_FALSE, 'el POST humano debe escribir esSistema: false dentro de su comentarioTicket.create');
});

test('los avisos de sistema no pasan por la ruta de comentarios', () => {
  // close/cancelar/reabrir escriben su ComentarioTicket directamente, así que
  // la regla de "ticket cerrado" no los bloquea.
  for (const ruta of ['close', 'cancelar', 'reabrir']) {
    const source = readFileSync(
      new URL(`../src/app/api/tickets/[id]/${ruta}/route.ts`, import.meta.url),
      'utf8',
    );
    assert.match(source, /tx\.comentarioTicket\.create/, `${ruta} escribe su aviso directamente`);
    assert.doesNotMatch(source, /\/comentarios/, `${ruta} no llama a la ruta de comentarios`);
  }
});
