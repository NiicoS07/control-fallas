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

import { TenantStatus } from '@prisma/client';
import { NextRequest } from 'next/server';
import { issueAccessSession } from '../src/lib/auth/session';
import { prisma } from '../src/lib/prisma';
import { POST as createTicket } from '../src/app/api/tickets/route';

/**
 * Deadlock al crear tickets en paralelo (ticket deadlock-crear-ticket).
 *
 * La prueba de carga (informe prueba-carga-rnf10) encontró que con 100
 * credenciales de escritorio reportando fallas a la vez, `POST /api/tickets`
 * fallaba el 43% de las veces con 500: Postgres aborta transacciones
 * Serializable por conflicto de escritura/deadlock bajo contención, y
 * `withIdempotency` no tenía backoff/jitter entre reintentos ni degradaba a
 * un 409/503 cuando el reintento se agotaba — devolvía 500 crudo.
 *
 * Reproduce la contención con N sesiones de una credencial del mismo laboratorio creando
 * tickets para su propio equipo al mismo tiempo (el mismo patrón que generó
 * el 43% en la prueba de carga) y exige 0 respuestas 500 y cero duplicados.
 */

type Escenario = Awaited<ReturnType<typeof crearEscenario>>;

async function crearEscenario(etiqueta: string, nCredenciales: number) {
  const suffix = `${etiqueta}-${Date.now()}-${process.pid}-${Math.floor(Math.random() * 1e6)}`;
  const tenant = await prisma.tenant.create({
    data: { status: TenantStatus.ACTIVE, slug: `concur-${suffix}`, nombre: `Concurrencia ${suffix}` },
  });
  const laboratorio = await prisma.laboratorio.create({
    data: { tenantId: tenant.id, nombre: `Lab ${suffix}` },
  });
  const tipoEquipo = await prisma.tipoEquipo.create({ data: { tenantId: tenant.id, nombre: `Tipo ${suffix}` } });

  const credential = await prisma.credencialDocente.create({
    data: { tenantId: tenant.id, laboratorioId: laboratorio.id, username: `concur-${suffix}`, passwordHash: 'integration-not-used' },
  });
  const credenciales = [];
  for (let i = 0; i < nCredenciales; i += 1) {
    const equipo = await prisma.equipo.create({
      data: {
        tenantId: tenant.id, tipoId: tipoEquipo.id, codigoQR: `CONCUR-${suffix}-${i}`,
        credencialDocenteId: credential.id, laboratorioId: laboratorio.id,
      },
    });
    const session = await issueAccessSession({
      kind: 'DESKTOP_CREDENTIAL', id: credential.id, tenantId: tenant.id, tenantAccessEpoch: 0,
      role: 'DESKTOP_CREDENTIAL', authEpoch: credential.authEpoch, username: credential.username,
    });
    credenciales.push({ credential, equipo, token: session.accessToken });
  }

  return { tenant, laboratorio, tipoEquipo, credenciales };
}

async function limpiar(e: Escenario) {
  const credentialIds = e.credenciales.map((c) => c.credential.id);
  await prisma.idempotencyRecord.deleteMany({ where: { principalId: { in: credentialIds } } });
  await prisma.eventDelivery.deleteMany({ where: { event: { tenantId: e.tenant.id } } });
  await prisma.domainEvent.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.auditLog.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.historialEquipo.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.ticketEquipoItem.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.ticket.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.equipo.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.tipoEquipo.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.credencialDocente.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.laboratorio.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.tenant.delete({ where: { id: e.tenant.id } });
}

const pedirCreacion = (equipoId: number, token: string) =>
  new NextRequest('http://localhost/api/tickets', {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
      'idempotency-key': randomUUID(),
    },
    body: JSON.stringify({ equipos: [{ equipoId }], tipo: 'FALLA' }),
  });

type RespuestaApi = {
  data?: { id?: number };
  error?: { code?: string; message?: string };
};

test('ticket.create: N sesiones de una credencial del mismo laboratorio crean tickets a la vez sin 500 ni duplicados', async () => {
  const N = 40;
  const e = await crearEscenario('paralelo', N);
  try {
    const respuestas = await Promise.all(
      e.credenciales.map((c) => createTicket(pedirCreacion(c.equipo.id, c.token))),
    );

    const cuerpos: { status: number; body: RespuestaApi }[] = [];
    for (const r of respuestas) {
      cuerpos.push({ status: r.status, body: (await r.json()) as RespuestaApi });
    }

    // El criterio de aceptacion del ticket es explicito: nunca un 500 crudo.
    // Si todavia hay contencion tras agotar los reintentos, la respuesta
    // correcta es 409/503 con Retry-After -- eso no es una falla del fix.
    const crudos500 = cuerpos.filter((c) => c.status >= 500 && c.status !== 503);
    assert.equal(
      crudos500.length,
      0,
      `esperaba 0 respuestas 500 crudas, vinieron ${crudos500.length}: ${JSON.stringify(crudos500)}`,
    );

    const degradadas = cuerpos.filter((c) => c.status === 503);
    for (const d of degradadas) {
      assert.equal(d.body.error?.code, 'WRITE_CONFLICT');
    }
    // La mayoria debe terminar creando el ticket: el backoff/jitter existe
    // para que la contencion de Postgres (SSI, ver informe de carga) se
    // resuelva sola en casi todos los casos, no solo para evitar el 500.
    assert.ok(
      degradadas.length <= N * 0.15,
      `demasiada contencion sin resolver: ${degradadas.length}/${N} terminaron en 503: ${JSON.stringify(degradadas)}`,
    );

    const exitosas = cuerpos.filter((c) => c.status === 201);
    assert.equal(exitosas.length + degradadas.length, N, `cada respuesta debe ser 201 o 503, vinieron: ${JSON.stringify(cuerpos)}`);

    // Nada de tickets duplicados: a lo sumo un ticket por equipo/credencial,
    // exactamente uno por cada respuesta 201.
    const ticketsCreados = await prisma.ticket.findMany({ where: { tenantId: e.tenant.id } });
    assert.equal(ticketsCreados.length, exitosas.length);
    const idsUnicos = new Set(exitosas.map((c) => c.body.data?.id));
    assert.equal(idsUnicos.size, exitosas.length, 'cada respuesta exitosa debe traer un ticket.id distinto');

    // El outbox transaccional no duplica eventos: exactamente un DomainEvent
    // tipo TICKET por ticket creado (más N de TICKET_ITEM, N de EQUIPMENT),
    // y ninguno por los intentos que terminaron en 503 (nunca confirmaron).
    const eventosTicket = await prisma.domainEvent.count({
      where: { tenantId: e.tenant.id, aggregateType: 'TICKET' },
    });
    assert.equal(eventosTicket, exitosas.length, 'cada ticket debe emitir exactamente un DomainEvent TICKET, sin duplicados ni fantasmas');

    // Cada equipo quedó con exactamente un item de ticket activo (sin dobles
    // escrituras por un reintento que haya corrido el handler dos veces).
    const itemsPorEquipo = await prisma.ticketEquipoItem.groupBy({
      by: ['equipoId'],
      where: { tenantId: e.tenant.id },
      _count: { _all: true },
    });
    assert.ok(itemsPorEquipo.every((g) => g._count._all === 1), 'cada equipo debe tener exactamente un item de ticket');
  } finally {
    await limpiar(e);
  }
});
