import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { config as loadEnv } from 'dotenv';

const testDir = path.dirname(fileURLToPath(import.meta.url));
loadEnv({ path: path.resolve(testDir, '../.env.local') });
loadEnv({ path: path.resolve(testDir, '../.env') });

import { TenantStatus } from '@prisma/client';
import { NextRequest } from 'next/server';
import { issueAccessSession } from '../src/lib/auth/session';
import { prisma } from '../src/lib/prisma';
import { POST as createTicket } from '../src/app/api/tickets/route';
import { GET as getLabDetail } from '../src/app/api/laboratorios/desktop/[id]/route';

/**
 * Ticket "layout-guardado-no-desasigna" (item 4): una credencial de sala sin
 * ningun equipo con espacio -- por quedarse sin equipo, o porque su equipo
 * quedo sin laboratorio/aula, como le paso al equipo 6 en el incidente real
 * -- debe dar un codigo propio (CREDENCIAL_SIN_EQUIPO) con un mensaje claro,
 * no el FORBIDDEN generico que usa el escritorio para "no es tu espacio".
 */

async function crearEscenario(etiqueta: string) {
  const suffix = `${etiqueta}-${Date.now()}-${process.pid}-${Math.floor(Math.random() * 1e6)}`;
  const tenant = await prisma.tenant.create({
    data: { status: TenantStatus.ACTIVE, slug: `huerfana-${suffix}`, nombre: `Huerfana ${suffix}` },
  });
  const laboratorio = await prisma.laboratorio.create({ data: { tenantId: tenant.id, nombre: `Lab ${suffix}` } });
  const otroLaboratorio = await prisma.laboratorio.create({ data: { tenantId: tenant.id, nombre: `Otro lab ${suffix}` } });
  const tipoEquipo = await prisma.tipoEquipo.create({ data: { tenantId: tenant.id, nombre: `Tipo ${suffix}` } });

  const equipoEnLab = await prisma.equipo.create({
    data: { tenantId: tenant.id, tipoId: tipoEquipo.id, codigoQR: `HUE-A-${suffix}`, laboratorioId: laboratorio.id, estadoTecnico: 'OK' },
  });
  const equipoEnOtroLab = await prisma.equipo.create({
    data: { tenantId: tenant.id, tipoId: tipoEquipo.id, codigoQR: `HUE-B-${suffix}`, laboratorioId: otroLaboratorio.id, estadoTecnico: 'OK' },
  });

  const credencialIds: string[] = [];
  async function credencialConToken(username: string) {
    const credential = await prisma.credencialDocente.create({
      data: { tenantId: tenant.id, username, passwordHash: 'integration-not-used' },
    });
    credencialIds.push(credential.id);
    const session = await issueAccessSession({
      kind: 'DESKTOP_CREDENTIAL', id: credential.id, tenantId: tenant.id, tenantAccessEpoch: 0,
      role: 'DESKTOP_CREDENTIAL', authEpoch: credential.authEpoch, username: credential.username,
    });
    return { credential, token: session.accessToken };
  }

  return { tenant, laboratorio, otroLaboratorio, tipoEquipo, equipoEnLab, equipoEnOtroLab, credencialConToken, credencialIds };
}

type Escenario = Awaited<ReturnType<typeof crearEscenario>>;

async function limpiar(e: Escenario) {
  if (e.credencialIds.length) {
    await prisma.idempotencyRecord.deleteMany({ where: { principalId: { in: e.credencialIds } } });
  }
  await prisma.eventDelivery.deleteMany({ where: { event: { tenantId: e.tenant.id } } });
  await prisma.domainEvent.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.auditLog.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.historialEquipo.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.ticketEquipoItem.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.ticket.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.equipo.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.tipoEquipo.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.laboratorio.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.credencialDocente.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.tenant.delete({ where: { id: e.tenant.id } });
}

const postTicket = (token: string, body: unknown) =>
  createTicket(new NextRequest('http://localhost/api/tickets', {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', 'idempotency-key': randomUUID() },
    body: JSON.stringify(body),
  }));

const getDetalle = (token: string, labId: number) =>
  getLabDetail(new NextRequest(`http://localhost/api/laboratorios/desktop/${labId}`, {
    headers: { authorization: `Bearer ${token}` },
  }), { params: { id: String(labId) } });

const cuerpo = async (response: Response) => (await response.json()) as { data?: any; error?: { code?: string; message?: string } };

test('POST /api/tickets: una credencial sin ningun equipo da CREDENCIAL_SIN_EQUIPO, no FORBIDDEN', async () => {
  const e = await crearEscenario('sin-equipo');
  try {
    const { token } = await e.credencialConToken(`sin-equipo-${Date.now()}`);
    const response = await postTicket(token, { equipos: [{ equipoId: e.equipoEnLab.id, descripcion: 'x' }], tipo: 'FALLA' });
    const payload = await cuerpo(response);
    assert.equal(response.status, 403, JSON.stringify(payload));
    assert.equal(payload.error?.code, 'CREDENCIAL_SIN_EQUIPO');
    assert.match(payload.error?.message || '', /equipo asignado/i);
  } finally {
    await limpiar(e);
  }
});

test('POST /api/tickets: un equipo propio sin laboratorio/aula (huerfano) da CREDENCIAL_SIN_EQUIPO, igual que el incidente real', async () => {
  const e = await crearEscenario('huerfano');
  try {
    const { credential, token } = await e.credencialConToken(`huerfano-${Date.now()}`);
    // El equipo 6 del incidente: la credencial sigue apuntando a el, pero
    // quedo sin laboratorioId/aulaId tras el guardado masivo.
    await prisma.equipo.update({ where: { id: e.equipoEnLab.id }, data: { credencialDocenteId: credential.id, laboratorioId: null } });

    const response = await postTicket(token, { equipos: [{ equipoId: e.equipoEnOtroLab.id, descripcion: 'x' }], tipo: 'FALLA' });
    const payload = await cuerpo(response);
    assert.equal(response.status, 403, JSON.stringify(payload));
    assert.equal(payload.error?.code, 'CREDENCIAL_SIN_EQUIPO');
  } finally {
    await limpiar(e);
  }
});

test('POST /api/tickets: una credencial con equipo propio que reporta equipos de OTRO espacio sigue dando FORBIDDEN', async () => {
  const e = await crearEscenario('otro-espacio');
  try {
    const { credential, token } = await e.credencialConToken(`otro-espacio-${Date.now()}`);
    await prisma.equipo.update({ where: { id: e.equipoEnLab.id }, data: { credencialDocenteId: credential.id } });

    const response = await postTicket(token, { equipos: [{ equipoId: e.equipoEnOtroLab.id, descripcion: 'x' }], tipo: 'FALLA' });
    const payload = await cuerpo(response);
    assert.equal(response.status, 403, JSON.stringify(payload));
    assert.equal(payload.error?.code, 'FORBIDDEN');
    assert.notEqual(payload.error?.code, 'CREDENCIAL_SIN_EQUIPO');
  } finally {
    await limpiar(e);
  }
});

test('GET /api/laboratorios/desktop/[id]: credencial huerfana (sin equipo) da CREDENCIAL_SIN_EQUIPO al pedir cualquier laboratorio', async () => {
  const e = await crearEscenario('detalle-huerfana');
  try {
    const { token } = await e.credencialConToken(`detalle-huerfana-${Date.now()}`);
    const response = await getDetalle(token, e.laboratorio.id);
    const payload = await cuerpo(response);
    assert.equal(response.status, 403, JSON.stringify(payload));
    assert.equal(payload.error?.code, 'CREDENCIAL_SIN_EQUIPO');
  } finally {
    await limpiar(e);
  }
});

test('GET /api/laboratorios/desktop/[id]: con equipo propio en el espacio pedido, responde 200', async () => {
  const e = await crearEscenario('detalle-propio');
  try {
    const { credential, token } = await e.credencialConToken(`detalle-propio-${Date.now()}`);
    await prisma.equipo.update({ where: { id: e.equipoEnLab.id }, data: { credencialDocenteId: credential.id } });

    const response = await getDetalle(token, e.laboratorio.id);
    const payload = await cuerpo(response);
    assert.equal(response.status, 200, JSON.stringify(payload));
  } finally {
    await limpiar(e);
  }
});

test('GET /api/laboratorios/desktop/[id]: con equipo propio en OTRO espacio, pedir este laboratorio sigue dando FORBIDDEN (no CREDENCIAL_SIN_EQUIPO)', async () => {
  const e = await crearEscenario('detalle-otro-espacio');
  try {
    const { credential, token } = await e.credencialConToken(`detalle-otro-espacio-${Date.now()}`);
    await prisma.equipo.update({ where: { id: e.equipoEnOtroLab.id }, data: { credencialDocenteId: credential.id } });

    const response = await getDetalle(token, e.laboratorio.id);
    const payload = await cuerpo(response);
    assert.equal(response.status, 403, JSON.stringify(payload));
    assert.equal(payload.error?.code, 'FORBIDDEN');
  } finally {
    await limpiar(e);
  }
});
