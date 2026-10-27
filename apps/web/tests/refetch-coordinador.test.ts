import assert from 'node:assert/strict';
import test from 'node:test';
import { crearCoordinadorDeTicket } from '../src/lib/tickets/refetch-coordinador';

/**
 * Reproduce y fija el hallazgo [ALTO] de la revisión fría de
 * tablero-modal-ticket (bdb67d0): abrir el ticket A y cambiar a B antes de
 * que A responda dejaba el modal mostrando A de forma permanente, porque la
 * cadena de `finally` que reencadenaba el refetch pendiente seguía atada al
 * `ticketId` viejo. `crearCoordinadorDeTicket` es la pieza que
 * `useTicketDetalle` usa para evitarlo; estos tests prueban el coordinador
 * solo, sin React ni jsdom.
 */

/** Una promesa controlable desde afuera, para fijar el orden de resolución. */
function diferida<T>() {
  let resolver!: (valor: T) => void;
  const promesa = new Promise<T>((resolve) => {
    resolver = resolve;
  });
  return { promesa, resolver };
}

test('una respuesta que llega para un ticket que ya no es el activo queda descartada (esVigente)', async () => {
  const coordinador = crearCoordinadorDeTicket();
  coordinador.activar(1);
  assert.equal(coordinador.esVigente(1), true);

  coordinador.activar(2);
  assert.equal(coordinador.esVigente(1), false, 'el ticket 1 ya no es el activo');
  assert.equal(coordinador.esVigente(2), true);
});

test('abrir A, cambiar a B antes de que A responda: el refetch de A nunca llega a reencadenarse sobre B', async () => {
  const coordinador = crearCoordinadorDeTicket();
  const aplicados: Array<{ id: number; tipo: string }> = [];

  const fetchA = diferida<void>();
  coordinador.activar(1);
  // Arranca el refetch "completo" de A: queda en vuelo, esperando `fetchA`.
  // El `esVigente` de acá adentro replica exactamente lo que hace
  // `cargarTicket`/`cargarComentarios` en `useTicketDetalle`: el
  // coordinador solo decide si *arrancar* un refetch, no puede cancelar uno
  // que ya arrancó -- la llamada que lo ejecuta es quien se autochequea
  // después de su propio `await` antes de aplicar nada.
  const enVueloA = coordinador.ejecutarRefetch(1, 'completo', async (tipo) => {
    await fetchA.promesa;
    if (!coordinador.esVigente(1)) return;
    aplicados.push({ id: 1, tipo });
  });

  // Mientras A sigue en vuelo, llega un segundo refetch para A (p.ej. un
  // evento de tiempo real): como A sigue "en vuelo", queda anotado
  // pendiente -- esto es lo que la revisión fría probó que se perdía.
  const enColaA = coordinador.ejecutarRefetch(1, 'comentarios', async (tipo) => {
    if (!coordinador.esVigente(1)) return;
    aplicados.push({ id: 1, tipo: `pendiente-${tipo}-no-debería-correr` });
  });

  // El usuario cambia de tarjeta antes de que A responda: el modal reabre
  // el ticket B sin desmontarse.
  coordinador.activar(2);
  const fetchB = diferida<void>();
  const enVueloB = coordinador.ejecutarRefetch(2, 'completo', async (tipo) => {
    await fetchB.promesa;
    aplicados.push({ id: 2, tipo });
  });

  // B responde primero (red más rápida, o simplemente antes).
  fetchB.resolver();
  await enVueloB;
  assert.deepEqual(aplicados, [{ id: 2, tipo: 'completo' }], 'B se aplicó de inmediato');

  // A responde tarde: su `ejecutar` ya había arrancado (no se puede cancelar
  // una promesa lanzada), así que corre, pero su `finally` no debe
  // reencadenar el "pendiente" que había quedado anotado para A ni tocar
  // nada de B.
  fetchA.resolver();
  await enVueloA;
  await enColaA;

  assert.deepEqual(
    aplicados,
    [{ id: 2, tipo: 'completo' }],
    'la respuesta tardía de A no se reencadenó ni volvió a aplicarse: solo B quedó aplicado',
  );
  assert.equal(coordinador.esVigente(2), true, 'B sigue siendo el ticket activo');
});

test('ráfaga de refetches del mismo ticket: "completo" gana sobre "comentarios" y no se solapan', async () => {
  const coordinador = crearCoordinadorDeTicket();
  coordinador.activar(7);
  const ejecutados: string[] = [];
  const primero = diferida<void>();

  const p1 = coordinador.ejecutarRefetch(7, 'comentarios', async (tipo) => {
    await primero.promesa;
    ejecutados.push(tipo);
  });
  // Dos pedidos más mientras el primero sigue en vuelo: deben coalescerse en
  // uno solo, y "completo" debe ganarle a "comentarios".
  const p2 = coordinador.ejecutarRefetch(7, 'comentarios', async (tipo) => { ejecutados.push(tipo); });
  const p3 = coordinador.ejecutarRefetch(7, 'completo', async (tipo) => { ejecutados.push(tipo); });

  primero.resolver();
  await Promise.all([p1, p2, p3]);

  assert.deepEqual(ejecutados, ['comentarios', 'completo'], 'el primero corrió, y el coalescido fue "completo"');
});

test('cambiar de ticket con un refetch pendiente en cola abandona la cola: no se reencadena sobre el ticket viejo', async () => {
  // Distinto de los dos tests anteriores: acá se aisla específicamente lo
  // que garantiza el *coordinador* (nunca invocar el `ejecutar` de la cola
  // abandonada), no lo que le toca autochequear a quien lo llama (eso ya lo
  // prueba el test de arriba). Por eso el `ejecutar` de la cola ni se
  // molesta en mirar `esVigente`: si corre, el test falla igual.
  const coordinador = crearCoordinadorDeTicket();
  let colaInvocada = false;
  const primero = diferida<void>();

  coordinador.activar(1);
  const enVuelo = coordinador.ejecutarRefetch(1, 'completo', async () => {
    await primero.promesa;
  });
  // Queda pendiente para el ticket 1 (nunca debería invocarse: el usuario
  // cambia de ticket antes de que el primero termine).
  const enCola = coordinador.ejecutarRefetch(1, 'comentarios', async () => {
    colaInvocada = true;
  });

  coordinador.activar(2);
  primero.resolver();
  await enVuelo;
  await enCola;

  assert.equal(colaInvocada, false, 'la cola del ticket 1 se abandonó: el coordinador nunca invocó su refetch pendiente');
});

test('activar(null) deja sin ticket vigente: ninguna respuesta queda vigente', () => {
  const coordinador = crearCoordinadorDeTicket();
  coordinador.activar(5);
  assert.equal(coordinador.esVigente(5), true);
  coordinador.activar(null);
  assert.equal(coordinador.esVigente(5), false);
});
