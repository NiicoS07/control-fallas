import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { config as loadEnv } from 'dotenv';

// Carga explícita del entorno, igual que las otras suites de integración: no
// depende de la convención de dotenv que aplique el runner, y nunca pisa el
// DATABASE_URL que pasa el arnés de Postgres efímero.
const testDir = path.dirname(fileURLToPath(import.meta.url));
loadEnv({ path: path.resolve(testDir, '../.env.local') });
loadEnv({ path: path.resolve(testDir, '../.env') });

import { RolUsuario, TenantStatus, UserAccountState } from '@prisma/client';
import { NextRequest } from 'next/server';
import { issueAccessSession } from '../src/lib/auth/session';
import { prisma } from '../src/lib/prisma';
import { PATCH as assignTicket } from '../src/app/api/tickets/[id]/asignar/route';
import { PATCH as cancelTicket } from '../src/app/api/tickets/[id]/cancelar/route';
import { POST as closeTicket } from '../src/app/api/tickets/[id]/close/route';
import { POST as commentTicket } from '../src/app/api/tickets/[id]/comentarios/route';
import { PATCH as editTicket } from '../src/app/api/tickets/[id]/editar/route';
import { PATCH as releaseTicket } from '../src/app/api/tickets/[id]/liberar/route';
import { POST as reopenTicket } from '../src/app/api/tickets/[id]/reabrir/route';

/**
 * Columna `ComentarioTicket.esSistema` (deuda de RF024): los productores
 * (asignar/cancelar/close/liberar/editar/reabrir) la escriben `true`, el POST
 * humano siempre `false` -aunque el body intente mandar otra cosa-, y el
 * backfill de la migración marca lo histórico con la misma heurística de
 * texto que usaba `esComentarioDeSistema` antes de que la columna existiera.
 */

type Escenario = Awaited<ReturnType<typeof crearEscenario>>;

async function crearEscenario(etiqueta: string) {
  const suffix = `${etiqueta}-${Date.now()}-${process.pid}-${Math.floor(Math.random() * 1e6)}`;
  const tenant = await prisma.tenant.create({
    data: { status: TenantStatus.ACTIVE, slug: `essist-${suffix}`, nombre: `EsSistema ${suffix}` },
  });
  const makeUser = (label: string, rol: RolUsuario) => prisma.usuario.create({ data: {
    tenantId: tenant.id, email: `${label}-${suffix}@example.test`, nombre: label, apellido: 'EsSistema',
    rut: `ESSIST-${label}-${suffix}`, telefono: '900000001', rol, activo: true,
    accountState: UserAccountState.ACTIVE, emailVerificado: true,
    authCredential: { create: { passwordHash: 'integration-not-used' } },
  } });
  const [admin, support] = await Promise.all([
    makeUser('admin', RolUsuario.ADMIN),
    makeUser('support', RolUsuario.SOPORTE_TECNICO),
  ]);
  const tipoEquipo = await prisma.tipoEquipo.create({ data: { tenantId: tenant.id, nombre: `Tipo ${suffix}` } });
  const equipo = await prisma.equipo.create({
    data: { tenantId: tenant.id, tipoId: tipoEquipo.id, codigoQR: `ESSIST-${suffix}`, estadoTecnico: 'OK' },
  });
  const [adminSession, supportSession] = await Promise.all([
    issueAccessSession({ kind: 'USER', id: admin.id, tenantId: tenant.id, tenantAccessEpoch: 0, role: admin.rol, authEpoch: admin.authEpoch, email: admin.email }),
    issueAccessSession({ kind: 'USER', id: support.id, tenantId: tenant.id, tenantAccessEpoch: 0, role: support.rol, authEpoch: support.authEpoch, email: support.email }),
  ]);
  return {
    tenant, admin, support, tipoEquipo, equipo,
    adminToken: adminSession.accessToken,
    supportToken: supportSession.accessToken,
  };
}

async function limpiar(e: Escenario) {
  await prisma.idempotencyRecord.deleteMany({ where: { principalId: { in: [e.admin.id, e.support.id] } } });
  await prisma.eventDelivery.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.domainEvent.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.auditLog.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.ticketReapertura.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.comentarioTicket.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.historialEquipo.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.ticketEquipoItem.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.ticket.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.equipo.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.tipoEquipo.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.authCredential.deleteMany({ where: { userId: { in: [e.admin.id, e.support.id] } } });
  await prisma.usuario.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.tenant.delete({ where: { id: e.tenant.id } });
}

const pedir = (url: string, method: string, token: string, body?: unknown) =>
  new NextRequest(`http://localhost${url}`, {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
      'idempotency-key': randomUUID(),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

const ultimoComentario = async (tenantId: string, ticketId: number) =>
  prisma.comentarioTicket.findFirstOrThrow({ where: { tenantId, ticketId }, orderBy: { id: 'desc' } });

test('cada productor de avisos escribe esSistema: true en el comentario que genera', async () => {
  const e = await crearEscenario('productores');
  try {
    // asignar: ticket libre, lo toma soporte.
    const paraAsignar = await prisma.ticket.create({
      data: { tenantId: e.tenant.id, titulo: 'Para asignar', estado: 'PENDIENTE' },
    });
    assert.equal(
      (await assignTicket(pedir(`/api/tickets/${paraAsignar.id}/asignar`, 'PATCH', e.supportToken), { params: { id: String(paraAsignar.id) } })).status,
      200,
    );
    const avisoAsignar = await ultimoComentario(e.tenant.id, paraAsignar.id);
    assert.equal(avisoAsignar.esSistema, true);
    assert.match(avisoAsignar.mensaje, /tomo este ticket\.$/);

    // liberar: ticket ya asignado.
    const paraLiberar = await prisma.ticket.create({
      data: { tenantId: e.tenant.id, titulo: 'Para liberar', estado: 'EN_REVISION', asignadoA: e.support.id, asignadoANombre: e.support.nombre },
    });
    assert.equal(
      (await releaseTicket(pedir(`/api/tickets/${paraLiberar.id}/liberar`, 'PATCH', e.adminToken), { params: { id: String(paraLiberar.id) } })).status,
      200,
    );
    const avisoLiberar = await ultimoComentario(e.tenant.id, paraLiberar.id);
    assert.equal(avisoLiberar.esSistema, true);
    assert.match(avisoLiberar.mensaje, /libero este ticket\.$/);

    // close: ticket reparado, con comentario de cierre.
    const paraCerrar = await prisma.ticket.create({
      data: { tenantId: e.tenant.id, titulo: 'Para cerrar', estado: 'REPARADO', asignadoA: e.support.id, asignadoANombre: e.support.nombre },
    });
    await prisma.ticketEquipoItem.create({
      data: { tenantId: e.tenant.id, ticketId: paraCerrar.id, equipoId: e.equipo.id, descripcionFalla: 'Listo', estado: 'REPARADO' },
    });
    assert.equal(
      (await closeTicket(pedir(`/api/tickets/${paraCerrar.id}/close`, 'POST', e.adminToken, { comentario: 'Cable cambiado' }), { params: { id: String(paraCerrar.id) } })).status,
      200,
    );
    const avisoCerrar = await ultimoComentario(e.tenant.id, paraCerrar.id);
    assert.equal(avisoCerrar.esSistema, true);
    assert.equal(avisoCerrar.mensaje, '[Cierre] Cable cambiado');

    // cancelar: ticket libre y pendiente.
    const paraCancelar = await prisma.ticket.create({
      data: { tenantId: e.tenant.id, titulo: 'Para cancelar', estado: 'PENDIENTE' },
    });
    assert.equal(
      (await cancelTicket(pedir(`/api/tickets/${paraCancelar.id}/cancelar`, 'PATCH', e.adminToken, { motivo: 'Ya no corresponde' }), { params: { id: String(paraCancelar.id) } })).status,
      200,
    );
    const avisoCancelar = await ultimoComentario(e.tenant.id, paraCancelar.id);
    assert.equal(avisoCancelar.esSistema, true);
    assert.equal(avisoCancelar.mensaje, '[Cancelacion] Ya no corresponde');

    // editar: cualquier edicion valida.
    const paraEditar = await prisma.ticket.create({
      data: { tenantId: e.tenant.id, titulo: 'Para editar', estado: 'PENDIENTE' },
    });
    assert.equal(
      (await editTicket(pedir(`/api/tickets/${paraEditar.id}/editar`, 'PATCH', e.adminToken, { titulo: 'Titulo nuevo' }), { params: { id: String(paraEditar.id) } })).status,
      200,
    );
    const avisoEditar = await ultimoComentario(e.tenant.id, paraEditar.id);
    assert.equal(avisoEditar.esSistema, true);
    assert.equal(avisoEditar.mensaje, '[Edicion] Ticket actualizado');

    // reabrir: ticket cerrado con al menos un item.
    const paraReabrir = await prisma.ticket.create({
      data: { tenantId: e.tenant.id, titulo: 'Para reabrir', estado: 'CERRADO', fechaCierre: new Date() },
    });
    const itemReabrir = await prisma.ticketEquipoItem.create({
      data: { tenantId: e.tenant.id, ticketId: paraReabrir.id, equipoId: e.equipo.id, descripcionFalla: 'Volvio a fallar', estado: 'REPARADO' },
    });
    assert.equal(
      (await reopenTicket(pedir(`/api/tickets/${paraReabrir.id}/reabrir`, 'POST', e.adminToken, {
        motivo: 'El problema persiste', equiposSeleccionados: [itemReabrir.id],
      }), { params: { id: String(paraReabrir.id) } })).status,
      200,
    );
    const avisoReabrir = await ultimoComentario(e.tenant.id, paraReabrir.id);
    assert.equal(avisoReabrir.esSistema, true);
    assert.equal(avisoReabrir.mensaje, '[Reapertura] El problema persiste');
  } finally {
    await limpiar(e);
  }
});

test('el POST humano de comentarios siempre escribe esSistema: false, aunque el body intente otra cosa', async () => {
  const e = await crearEscenario('humano');
  try {
    const ticket = await prisma.ticket.create({
      data: { tenantId: e.tenant.id, titulo: 'Conversacion', estado: 'EN_REVISION', asignadoA: e.support.id, asignadoANombre: e.support.nombre },
    });

    // El cliente no tiene como mandar `esSistema`: el body solo trae
    // `mensaje`/`content`, pero si de todas formas viaja en el JSON la ruta lo
    // ignora y escribe false.
    const response = await commentTicket(
      pedir(`/api/tickets/${ticket.id}/comentarios`, 'POST', e.supportToken, { mensaje: '[Cierre] esto lo escribio una persona', esSistema: true }),
      { params: { id: String(ticket.id) } },
    );
    assert.equal(response.status, 201);

    const comentario = await ultimoComentario(e.tenant.id, ticket.id);
    assert.equal(comentario.esSistema, false);
    assert.equal(comentario.mensaje, '[Cierre] esto lo escribio una persona');
  } finally {
    await limpiar(e);
  }
});

test('el backfill de la migracion marca los casos correctos y no marca un mensaje humano parecido', async () => {
  const e = await crearEscenario('backfill');
  try {
    const ticket = await prisma.ticket.create({
      data: { tenantId: e.tenant.id, titulo: 'Historico', estado: 'PENDIENTE' },
    });

    // Simula el estado anterior a la migracion: todo con esSistema=false, como
    // quedaba por el valor por defecto antes del backfill.
    const esperaSistema = [
      'Soporte Uno tomo este ticket.',
      'Soporte Uno libero este ticket.',
      'soporte uno TOMÓ este ticket.',
      '[Cancelacion] Ya no corresponde',
      '[Edición] Ticket actualizado',
      '[Reapertura] El problema persiste',
      '[Cierre] Se reemplazó el cable',
      // Hallazgo 1 de la revision fria: un '\n' antes del prefijo. `trim()` en
      // Postgres solo quita espacios, no saltos de linea; `regexp_replace`
      // con la clase `\s` si los quita, igual que `.trim()` en JS.
      '\n[Cierre] Historico con salto de linea antes del prefijo',
    ];
    const esperaHumano = [
      'Encontre un problema de cierre en el equipo',
      '¿Lo libero mañana?',
      'hola, voy en camino',
      'el proyector tomo mucho polvo',
    ];
    const filas = await Promise.all(
      [...esperaSistema, ...esperaHumano].map((mensaje) =>
        prisma.comentarioTicket.create({
          data: {
            tenantId: e.tenant.id, ticketId: ticket.id, autorId: e.admin.id,
            autorNombre: 'Soporte Uno', autorTipo: 'SOPORTE_TECNICO', mensaje, esSistema: false,
          },
        }),
      ),
    );

    // El mismo UPDATE que corre la migracion, acotado a este ticket para no
    // tocar datos de otras pruebas.
    const migrationSql = readFileSync(
      new URL('../../../prisma/migrations/20261020090000_comentario_es_sistema/migration.sql', import.meta.url),
      'utf8',
    );
    const match = migrationSql.match(/UPDATE "ComentarioTicket"\s*\nSET "esSistema" = true\s*\nWHERE\s*\n([\s\S]*?);/);
    assert.ok(match, 'la migracion debe tener el UPDATE de backfill con la forma esperada');
    const predicado = match![1].trim();
    await prisma.$executeRawUnsafe(
      `UPDATE "ComentarioTicket" SET "esSistema" = true WHERE (${predicado}) AND "ticketId" = $1`,
      ticket.id,
    );

    const actualizadas = await prisma.comentarioTicket.findMany({
      where: { id: { in: filas.map((fila) => fila.id) } },
      select: { mensaje: true, esSistema: true },
    });
    const porMensaje = new Map(actualizadas.map((fila) => [fila.mensaje, fila.esSistema]));

    for (const mensaje of esperaSistema) {
      assert.equal(porMensaje.get(mensaje), true, `deberia marcarse como sistema: ${mensaje}`);
    }
    for (const mensaje of esperaHumano) {
      assert.equal(porMensaje.get(mensaje), false, `no deberia marcarse como sistema: ${mensaje}`);
    }
  } finally {
    await limpiar(e);
  }
});

test('regresion: un mensaje humano que empieza con "[Cierre]" escrito despues de la migracion se guarda como mensaje normal', async () => {
  const e = await crearEscenario('regresion');
  try {
    const ticket = await prisma.ticket.create({
      data: { tenantId: e.tenant.id, titulo: 'Regresion', estado: 'EN_REVISION', asignadoA: e.support.id, asignadoANombre: e.support.nombre },
    });

    const response = await commentTicket(
      pedir(`/api/tickets/${ticket.id}/comentarios`, 'POST', e.supportToken, { mensaje: '[Cierre] del contrato de arriendo, no del ticket' }),
      { params: { id: String(ticket.id) } },
    );
    assert.equal(response.status, 201);

    const comentario = await ultimoComentario(e.tenant.id, ticket.id);
    // La columna real dice que no es un aviso de sistema, aunque el texto
    // coincida con el prefijo que usaba la heuristica vieja.
    assert.equal(comentario.esSistema, false);

    const { esComentarioDeSistema } = (await import('../src/lib/tickets/chat')) as typeof import('../src/lib/tickets/chat');
    assert.equal(esComentarioDeSistema(comentario), false);
  } finally {
    await limpiar(e);
  }
});
