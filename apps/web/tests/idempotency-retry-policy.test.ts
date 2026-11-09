import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { config as loadEnv } from 'dotenv';

// Misma convención que las otras suites de integración: carga explícita del
// entorno, nunca pisa el DATABASE_URL que pasa el arnés de Postgres efímero.
const testDir = path.dirname(fileURLToPath(import.meta.url));
loadEnv({ path: path.resolve(testDir, '../.env.local') });
loadEnv({ path: path.resolve(testDir, '../.env') });

import { NextRequest } from 'next/server';
import { prisma } from '../src/lib/prisma';
import { PrincipalKind, withIdempotency } from '../src/lib/api/idempotency';
import { successOutcome } from '../src/lib/api/rest';

/**
 * Hallazgos #1 y #2 de la revisión fría de deadlock-crear-ticket:
 *
 * #1: el presupuesto de reintento de `withIdempotency` era una política
 * única para las ~70 rutas que lo usan. Al menos una ruta real
 * (`platform.tenant.activate`, que clona un catálogo fila por fila) hace
 * trabajo secuencial que puede agotar el timeout de transacción de Prisma
 * sin ninguna contención real — y el fix anterior la reintentaba como si
 * fuera contención, duplicando el costo antes de caer igual a un 503.
 * `retryPolicy` ahora deja declarar `txTimeoutMs`/`retryOnTxTimeout` por
 * ruta. Este test simula esa misma forma de "lento, no contencioso" con un
 * `execute` que tarda más que el timeout por una razón ajena a Postgres (un
 * `setTimeout` puro), sin depender de datos reales de ninguna ruta.
 *
 * #2: `P2024` (el pool de conexiones agotado) no estaba en el filtro de
 * reintento, así que escapaba crudo por el mismo bug de `return
 * withIdempotency(...)` sin `await` que motivó este ticket. Ahora se
 * reconoce y cae a un 503 limpio, sin reintentarlo dentro del mismo
 * request (reintentar un pool ya agotado lo empeora, no lo arregla).
 */

const pedir = (body: unknown = {}) =>
  new NextRequest('http://localhost/api/_test-idempotency-policy', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'idempotency-key': randomUUID() },
    body: JSON.stringify(body),
  });

type RespuestaApi = { data?: unknown; error?: { code?: string; message?: string } };
const cuerpo = async (r: Response) => (await r.json()) as RespuestaApi;

async function limpiarComandos(routeId: string) {
  await prisma.idempotencyRecord.deleteMany({ where: { routeId } });
}

const esperar = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

test('withIdempotency: retryPolicy.txTimeoutMs evita el 503 espurio de una ruta lenta pero sin contención, y no la reintenta si igual no alcanza', async () => {
  const routeId = `test.slow-route-${randomUUID()}`;
  try {
    // Caso A: el timeout configurado no alcanza para el trabajo real
    // (700ms) y la ruta declaró retryOnTxTimeout:false porque sabe que es
    // trabajo lento, no contención. Debe fallar una sola vez, rápido
    // (~300ms) -- nunca reintentar el mismo trabajo lento desde cero.
    const inicioA = Date.now();
    const respuestaA = await withIdempotency({
      request: pedir({ caso: 'A' }),
      routeId,
      principalKind: PrincipalKind.ANONYMOUS,
      principalId: 'anon',
      body: { caso: 'A' },
      retryPolicy: { txTimeoutMs: 300, retryOnTxTimeout: false },
      execute: async (_tx, context) => {
        await esperar(700);
        return successOutcome({ ok: true }, context.meta, 201);
      },
    });
    const duracionA = Date.now() - inicioA;
    const bodyA = await cuerpo(respuestaA);
    assert.equal(respuestaA.status, 503, `esperaba 503, vino ${respuestaA.status}: ${JSON.stringify(bodyA)}`);
    assert.equal(bodyA.error?.code, 'WRITE_CONFLICT');
    // Un reintento del mismo trabajo lento habría costado otro ciclo
    // completo (~300ms de timeout + ~700ms de trabajo de nuevo). Sin
    // reintento, el costo total debe quedar cerca de un solo ciclo.
    assert.ok(duracionA < 1200, `no deberia reintentar el timeout de trabajo lento (tardo ${duracionA}ms)`);

    // Caso B: el mismo trabajo lento (700ms), pero con txTimeoutMs
    // suficiente para que termine -- debe completar normalmente, no caer en
    // un 503 espurio solo porque el trabajo real tarda.
    const respuestaB = await withIdempotency({
      request: pedir({ caso: 'B' }),
      routeId,
      principalKind: PrincipalKind.ANONYMOUS,
      principalId: 'anon',
      body: { caso: 'B' },
      retryPolicy: { txTimeoutMs: 3000, retryOnTxTimeout: false },
      execute: async (_tx, context) => {
        await esperar(700);
        return successOutcome({ ok: true }, context.meta, 201);
      },
    });
    assert.equal(respuestaB.status, 201, `esperaba 201, vino ${respuestaB.status}: ${JSON.stringify(await cuerpo(respuestaB))}`);
  } finally {
    await limpiarComandos(routeId);
  }
});

test('withIdempotency: P2024 (pool de conexiones agotado) cae a 503 WRITE_CONFLICT sin reintentar dentro del mismo request', async () => {
  const routeId = `test.pool-timeout-${randomUUID()}`;
  const originalTransaction = prisma.$transaction.bind(prisma);
  let callCount = 0;
  // Simula el error que Prisma reporta cuando el pool de conexiones se
  // agota (P2024): no hay forma barata de forzar un pool real agotado en un
  // test determinista, así que se monkeypatchea `$transaction` para este
  // caso puntual y se restaura en el `finally`. El claim de idempotencia
  // (fuera de `$transaction`) sigue yendo contra la base real.
  (prisma as unknown as { $transaction: typeof prisma.$transaction }).$transaction = (async () => {
    callCount += 1;
    throw Object.assign(new Error('Timed out fetching a new connection from the connection pool.'), {
      code: 'P2024',
      clientVersion: 'test',
    });
  }) as typeof prisma.$transaction;
  try {
    const respuesta = await withIdempotency({
      request: pedir({}),
      routeId,
      principalKind: PrincipalKind.ANONYMOUS,
      principalId: 'anon',
      body: {},
      execute: async (_tx, context) => successOutcome({ ok: true }, context.meta, 201),
    });
    const body = await cuerpo(respuesta);
    assert.equal(respuesta.status, 503, `esperaba 503, vino ${respuesta.status}: ${JSON.stringify(body)}`);
    assert.equal(body.error?.code, 'WRITE_CONFLICT');
    assert.equal(respuesta.headers.get('retry-after'), '1');
    assert.equal(callCount, 1, 'P2024 no debe reintentarse dentro del mismo request');
  } finally {
    (prisma as unknown as { $transaction: typeof prisma.$transaction }).$transaction = originalTransaction;
    await limpiarComandos(routeId);
  }
});


test('withIdempotency retries a raw Postgres serialization failure and persists only the successful attempt', async () => {
  const routeId = `test.raw-serialization-${randomUUID()}`;
  let attempts = 0;
  try {
    const response = await withIdempotency({
      request: pedir({}), routeId, principalKind: PrincipalKind.ANONYMOUS, principalId: 'anon', body: {},
      execute: async (tx, context) => {
        attempts += 1;
        if (attempts === 1) await tx.$executeRawUnsafe("DO $$ BEGIN RAISE EXCEPTION 'concurrent row changed' USING ERRCODE = '40001'; END $$;");
        return successOutcome({ ok: true }, context.meta, 201);
      },
    });
    assert.equal(response.status, 201);
    assert.equal(attempts, 2);
    assert.equal(await prisma.idempotencyRecord.count({ where: { routeId, status: 'COMPLETED', responseStatus: 201 } }), 1);
  } finally { await limpiarComandos(routeId); }
});
