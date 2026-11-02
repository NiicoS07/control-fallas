import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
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
import { GET as getTicketDetail } from '../src/app/api/tickets/[id]/route';
import { GET as getComentarios, POST as postComentario } from '../src/app/api/tickets/[id]/comentarios/route';

/**
 * `GET /api/tickets/[id]/comentarios` (ticket "realtime-web-mejoras"):
 * refetch liviano para cuando el único changeKind de un evento es
 * `commented`. Debe compartir tenant y autorizacion con el detalle
 * (`TICKET_VIEW`, no `TICKET_COMMENT`: ver el ticket antes de tomarlo no
 * habilita a comentarlo, pero sí a refrescar lo que ya se puede ver) y
 * devolver `esSistema`.
 */

type Escenario = Awaited<ReturnType<typeof crearEscenario>>;

async function crearEscenario(etiqueta: string) {
  const suffix = `${etiqueta}-${Date.now()}-${process.pid}-${Math.floor(Math.random() * 1e6)}`;
  const [tenantA, tenantB] = await Promise.all([
    prisma.tenant.create({ data: { status: TenantStatus.ACTIVE, slug: `com-a-${suffix}`, nombre: `ComentariosA ${suffix}` } }),
    prisma.tenant.create({ data: { status: TenantStatus.ACTIVE, slug: `com-b-${suffix}`, nombre: `ComentariosB ${suffix}` } }),
  ]);
  const makeUser = (tenantId: string, label: string, rol: RolUsuario) => prisma.usuario.create({ data: {
    tenantId, email: `${label}-${suffix}@example.test`, nombre: label, apellido: 'Comentarios',
    rut: `COM-${label}-${suffix}`, telefono: '900000002', rol, activo: true,
    accountState: UserAccountState.ACTIVE, emailVerificado: true,
    authCredential: { create: { passwordHash: 'integration-not-used' } },
  } });
  const [admin, assignedSupport, otroSupport, otroTenantAdmin] = await Promise.all([
    makeUser(tenantA.id, 'admin', RolUsuario.ADMIN),
    makeUser(tenantA.id, 'asignado', RolUsuario.SOPORTE_TECNICO),
    makeUser(tenantA.id, 'otro', RolUsuario.SOPORTE_TECNICO),
    makeUser(tenantB.id, 'adminb', RolUsuario.ADMIN),
  ]);
  const ticket = await prisma.ticket.create({
    data: { tenantId: tenantA.id, titulo: `Ticket ${suffix}`, estado: 'EN_REVISION', asignadoA: assignedSupport.id, asignadoANombre: assignedSupport.nombre },
  });
  const [adminSession, assignedSession, otroSupportSession, otroTenantSession] = await Promise.all([
    issueAccessSession({ kind: 'USER', id: admin.id, tenantId: tenantA.id, tenantAccessEpoch: 0, role: admin.rol, authEpoch: admin.authEpoch, email: admin.email }),
    issueAccessSession({ kind: 'USER', id: assignedSupport.id, tenantId: tenantA.id, tenantAccessEpoch: 0, role: assignedSupport.rol, authEpoch: assignedSupport.authEpoch, email: assignedSupport.email }),
    issueAccessSession({ kind: 'USER', id: otroSupport.id, tenantId: tenantA.id, tenantAccessEpoch: 0, role: otroSupport.rol, authEpoch: otroSupport.authEpoch, email: otroSupport.email }),
    issueAccessSession({ kind: 'USER', id: otroTenantAdmin.id, tenantId: tenantB.id, tenantAccessEpoch: 0, role: otroTenantAdmin.rol, authEpoch: otroTenantAdmin.authEpoch, email: otroTenantAdmin.email }),
  ]);
  return {
    tenantA, tenantB, admin, assignedSupport, otroSupport, otroTenantAdmin, ticket,
    adminToken: adminSession.accessToken,
    assignedToken: assignedSession.accessToken,
    otroSupportToken: otroSupportSession.accessToken,
    otroTenantToken: otroTenantSession.accessToken,
  };
}

async function limpiar(e: Escenario) {
  await prisma.idempotencyRecord.deleteMany({ where: { principalId: { in: [e.admin.id, e.assignedSupport.id, e.otroSupport.id, e.otroTenantAdmin.id] } } });
  await prisma.eventDelivery.deleteMany({ where: { tenantId: { in: [e.tenantA.id, e.tenantB.id] } } });
  await prisma.domainEvent.deleteMany({ where: { tenantId: { in: [e.tenantA.id, e.tenantB.id] } } });
  await prisma.auditLog.deleteMany({ where: { tenantId: { in: [e.tenantA.id, e.tenantB.id] } } });
  await prisma.comentarioTicket.deleteMany({ where: { tenantId: e.tenantA.id } });
  await prisma.ticket.deleteMany({ where: { tenantId: e.tenantA.id } });
  await prisma.authCredential.deleteMany({ where: { userId: { in: [e.admin.id, e.assignedSupport.id, e.otroSupport.id, e.otroTenantAdmin.id] } } });
  await prisma.usuario.deleteMany({ where: { tenantId: { in: [e.tenantA.id, e.tenantB.id] } } });
  await prisma.tenant.deleteMany({ where: { id: { in: [e.tenantA.id, e.tenantB.id] } } });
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

test('devuelve los mismos comentarios (con esSistema) que trae el detalle, para quien puede ver el detalle', async () => {
  const e = await crearEscenario('paridad');
  try {
    await postComentario(
      pedir(`/api/tickets/${e.ticket.id}/comentarios`, 'POST', e.assignedToken, { mensaje: 'Hola, reviso el equipo' }),
      { params: { id: String(e.ticket.id) } },
    );
    await prisma.comentarioTicket.create({
      data: { tenantId: e.tenantA.id, ticketId: e.ticket.id, autorId: e.assignedSupport.id, autorNombre: e.assignedSupport.nombre, autorTipo: 'SOPORTE_TECNICO', mensaje: 'Aviso de sistema', esSistema: true },
    });

    const detalleRes = await getTicketDetail(pedir(`/api/tickets/${e.ticket.id}`, 'GET', e.adminToken), { params: { id: String(e.ticket.id) } });
    assert.equal(detalleRes.status, 200);
    const detalle = (await detalleRes.json()).data as { comentarios: Array<{ id: number; mensaje: string; esSistema: boolean }> };

    const comentariosRes = await getComentarios(pedir(`/api/tickets/${e.ticket.id}/comentarios`, 'GET', e.adminToken), { params: { id: String(e.ticket.id) } });
    assert.equal(comentariosRes.status, 200);
    const comentarios = (await comentariosRes.json()).data as Array<{ id: number; mensaje: string; esSistema: boolean; createdAt: string }>;

    assert.equal(comentarios.length, 2);
    assert.deepEqual(
      [...comentarios].sort((a, b) => a.id - b.id).map((c) => ({ id: c.id, mensaje: c.mensaje, esSistema: c.esSistema })),
      [...detalle.comentarios].sort((a, b) => a.id - b.id).map((c) => ({ id: c.id, mensaje: c.mensaje, esSistema: c.esSistema })),
    );
    // Fecha como ISO crudo: la presentacion chilena la aplica el cliente
    // (lib/fechas), no esta ruta.
    assert.ok(!Number.isNaN(new Date(comentarios[0].createdAt).getTime()));
  } finally {
    await limpiar(e);
  }
});

test('el soporte asignado puede leer los comentarios (igual que el detalle)', async () => {
  const e = await crearEscenario('asignado');
  try {
    await postComentario(
      pedir(`/api/tickets/${e.ticket.id}/comentarios`, 'POST', e.assignedToken, { mensaje: 'Para el soporte asignado' }),
      { params: { id: String(e.ticket.id) } },
    );
    const res = await getComentarios(pedir(`/api/tickets/${e.ticket.id}/comentarios`, 'GET', e.assignedToken), { params: { id: String(e.ticket.id) } });
    assert.equal(res.status, 200);
  } finally {
    await limpiar(e);
  }
});

test('un soporte no asignado no puede leer los comentarios: 403, igual que el detalle', async () => {
  const e = await crearEscenario('no-asignado');
  try {
    const detalleRes = await getTicketDetail(pedir(`/api/tickets/${e.ticket.id}`, 'GET', e.otroSupportToken), { params: { id: String(e.ticket.id) } });
    const comentariosRes = await getComentarios(pedir(`/api/tickets/${e.ticket.id}/comentarios`, 'GET', e.otroSupportToken), { params: { id: String(e.ticket.id) } });
    assert.equal(detalleRes.status, 403);
    assert.equal(comentariosRes.status, 403);
  } finally {
    await limpiar(e);
  }
});

test('un soporte sin asignar puede leer los comentarios de un PENDIENTE sin asignar (paridad con TICKET_VIEW del detalle)', async () => {
  const e = await crearEscenario('pendiente-sin-asignar');
  try {
    await prisma.ticket.update({
      where: { id: e.ticket.id },
      data: { estado: 'PENDIENTE', asignadoA: null, asignadoANombre: null },
    });
    // Sin asignar solo comentaria quien reporto; el comentario se siembra directo.
    await prisma.comentarioTicket.create({
      data: { tenantId: e.tenantA.id, ticketId: e.ticket.id, autorId: e.admin.id, autorNombre: 'Credencial', autorTipo: 'DESKTOP_CREDENTIAL', mensaje: 'Equipo reportado, aun sin tomar', esSistema: false },
    });
    const detalleRes = await getTicketDetail(pedir(`/api/tickets/${e.ticket.id}`, 'GET', e.otroSupportToken), { params: { id: String(e.ticket.id) } });
    const comentariosRes = await getComentarios(pedir(`/api/tickets/${e.ticket.id}/comentarios`, 'GET', e.otroSupportToken), { params: { id: String(e.ticket.id) } });
    // Antes de este fix, el detalle (TICKET_VIEW) dejaba ver el PENDIENTE sin
    // asignar pero esta ruta (TICKET_COMMENT) respondia 403 al refrescar los
    // comentarios: la misma tarjeta que el tablero ofrece como "abrible" no
    // podia refrescar su conversacion.
    assert.equal(detalleRes.status, 200);
    assert.equal(comentariosRes.status, 200);
  } finally {
    await limpiar(e);
  }
});

test('un ticket de otro tenant responde 404, igual que el detalle (no se distingue de "no existe")', async () => {
  const e = await crearEscenario('cross-tenant');
  try {
    const detalleRes = await getTicketDetail(pedir(`/api/tickets/${e.ticket.id}`, 'GET', e.otroTenantToken), { params: { id: String(e.ticket.id) } });
    const comentariosRes = await getComentarios(pedir(`/api/tickets/${e.ticket.id}/comentarios`, 'GET', e.otroTenantToken), { params: { id: String(e.ticket.id) } });
    assert.equal(detalleRes.status, 404);
    assert.equal(comentariosRes.status, 404);
  } finally {
    await limpiar(e);
  }
});

test('un ticket inexistente responde 404', async () => {
  const e = await crearEscenario('inexistente');
  try {
    const res = await getComentarios(pedir('/api/tickets/999999999/comentarios', 'GET', e.adminToken), { params: { id: '999999999' } });
    assert.equal(res.status, 404);
  } finally {
    await limpiar(e);
  }
});

test('el detalle dice si quien mira puede comentar: solo el soporte asignado y con el ticket abierto (el admin lee)', async () => {
  const e = await crearEscenario('puede-comentar');
  try {
    const puedeComentar = async (token: string) => {
      const res = await getTicketDetail(pedir(`/api/tickets/${e.ticket.id}`, 'GET', token), { params: { id: String(e.ticket.id) } });
      assert.equal(res.status, 200);
      return ((await res.json()).data as { puedeComentar: boolean }).puedeComentar;
    };
    assert.equal(await puedeComentar(e.assignedToken), true);
    assert.equal(await puedeComentar(e.adminToken), false);
    // El admin tampoco puede escribir por la API (solo leer).
    const rechazo = await postComentario(
      pedir(`/api/tickets/${e.ticket.id}/comentarios`, 'POST', e.adminToken, { mensaje: 'No deberia entrar' }),
      { params: { id: String(e.ticket.id) } },
    );
    assert.equal(rechazo.status, 403);

    await prisma.ticket.update({ where: { id: e.ticket.id }, data: { estado: 'CERRADO', fechaCierre: new Date() } });
    assert.equal(await puedeComentar(e.assignedToken), false);
  } finally {
    await limpiar(e);
  }
});
