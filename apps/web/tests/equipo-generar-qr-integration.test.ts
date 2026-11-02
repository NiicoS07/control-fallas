import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { config as loadEnv } from 'dotenv';

const testDir = path.dirname(fileURLToPath(import.meta.url));
loadEnv({ path: path.resolve(testDir, '../.env.local') });
loadEnv({ path: path.resolve(testDir, '../.env') });

import { RolUsuario, TenantStatus, UserAccountState } from '@prisma/client';
import { NextRequest } from 'next/server';
import { prisma } from '../src/lib/prisma';
import { issueAccessSession } from '../src/lib/auth/session';
import { POST as generarQr } from '../src/app/api/equipos_api/generar-qr/route';

/**
 * `POST /api/equipos_api/generar-qr`: el QR solo nacia en el alta, asi que un
 * equipo creado sin el (o ya asignado a un laboratorio) no se podia imprimir.
 */

async function crearEscenario(etiqueta: string) {
  const suffix = `${etiqueta}-${Date.now()}-${process.pid}-${Math.floor(Math.random() * 1e6)}`;
  const tenant = await prisma.tenant.create({ data: { status: TenantStatus.ACTIVE, slug: `genqr-${suffix}`, nombre: `GenQr ${suffix}` } });
  const makeUser = (label: string, rol: RolUsuario) => prisma.usuario.create({ data: {
    tenantId: tenant.id, email: `${label}-${suffix}@example.test`, nombre: label, apellido: 'GenQr',
    rut: `GENQR-${label}-${suffix}`, telefono: '900000001', rol, activo: true,
    accountState: UserAccountState.ACTIVE, emailVerificado: true,
    authCredential: { create: { passwordHash: 'integration-not-used' } },
  } });
  const [admin, support] = await Promise.all([makeUser('admin', RolUsuario.ADMIN), makeUser('support', RolUsuario.SOPORTE_TECNICO)]);
  const tipo = await prisma.tipoEquipo.create({ data: { tenantId: tenant.id, nombre: `Tipo ${suffix}` } });
  const piso = await prisma.piso.create({ data: { tenantId: tenant.id, numero: 1, tipo: 'LABORATORIO', nombre: 'Piso 1' } });
  const lab = await prisma.laboratorio.create({ data: { tenantId: tenant.id, nombre: 'Lab', pisoId: piso.id } });
  // Uno asignado a un laboratorio y sin QR, otro sin QR y sin ubicacion, otro que ya tiene QR.
  const [asignado, suelto, conQr] = await Promise.all([
    prisma.equipo.create({ data: { tenantId: tenant.id, tipoId: tipo.id, laboratorioId: lab.id, codigoQR: null } }),
    prisma.equipo.create({ data: { tenantId: tenant.id, tipoId: tipo.id, codigoQR: null } }),
    prisma.equipo.create({ data: { tenantId: tenant.id, tipoId: tipo.id, codigoQR: `EXISTENTE-${suffix}` } }),
  ]);
  const [adminSession, supportSession] = await Promise.all([
    issueAccessSession({ kind: 'USER', id: admin.id, tenantId: tenant.id, tenantAccessEpoch: 0, role: admin.rol, authEpoch: admin.authEpoch, email: admin.email }),
    issueAccessSession({ kind: 'USER', id: support.id, tenantId: tenant.id, tenantAccessEpoch: 0, role: support.rol, authEpoch: support.authEpoch, email: support.email }),
  ]);
  return { tenant, admin, support, lab, piso, asignado, suelto, conQr, adminToken: adminSession.accessToken, supportToken: supportSession.accessToken };
}
type Escenario = Awaited<ReturnType<typeof crearEscenario>>;

async function limpiar(e: Escenario) {
  await prisma.idempotencyRecord.deleteMany({ where: { principalId: { in: [e.admin.id, e.support.id] } } });
  await prisma.eventDelivery.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.domainEvent.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.auditLog.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.historialEquipo.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.equipo.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.laboratorio.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.piso.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.tipoEquipo.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.authCredential.deleteMany({ where: { userId: { in: [e.admin.id, e.support.id] } } });
  await prisma.usuario.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.tenant.delete({ where: { id: e.tenant.id } });
}

const pedir = (token: string, body: unknown) => new NextRequest('http://localhost/api/equipos_api/generar-qr', {
  method: 'POST',
  headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', 'idempotency-key': randomUUID() },
  body: JSON.stringify(body),
});

test('genera QR a los equipos sin codigo (tambien asignados) y no toca a los que ya tienen', async () => {
  const e = await crearEscenario('genera');
  try {
    const res = await generarQr(pedir(e.adminToken, { equipoIds: [e.asignado.id, e.suelto.id, e.conQr.id] }));
    assert.equal(res.status, 200);
    const data = (await res.json()).data as { generados: Array<{ id: number; codigoQR: string }>; yaTenian: number[] };
    assert.deepEqual(data.generados.map((g) => g.id).sort(), [e.asignado.id, e.suelto.id].sort());
    assert.deepEqual(data.yaTenian, [e.conQr.id]);

    const asignado = await prisma.equipo.findUniqueOrThrow({ where: { id: e.asignado.id } });
    assert.match(asignado.codigoQR ?? '', /^EQP-/);
    assert.equal(asignado.laboratorioId, e.lab.id, 'la asignacion no cambia');
    assert.equal(asignado.version, e.asignado.version + 1);
    const conQr = await prisma.equipo.findUniqueOrThrow({ where: { id: e.conQr.id } });
    assert.equal(conQr.codigoQR, e.conQr.codigoQR, 'el codigo existente no cambia');
    assert.equal(conQr.version, e.conQr.version);

    const eventos = await prisma.domainEvent.findMany({ where: { tenantId: e.tenant.id, aggregateType: 'EQUIPMENT' } });
    assert.equal(eventos.length, 2);
    assert.ok(eventos.every((ev) => ev.changeKinds.includes('qr_generated')));
  } finally { await limpiar(e); }
});

test('ids invalidos, de otro tenant o inexistentes se rechazan sin generar nada', async () => {
  const e = await crearEscenario('rechazos');
  try {
    assert.equal((await generarQr(pedir(e.adminToken, { equipoIds: [] }))).status, 400);
    assert.equal((await generarQr(pedir(e.adminToken, { equipoIds: [e.suelto.id, e.suelto.id] }))).status, 400);
    assert.equal((await generarQr(pedir(e.adminToken, { equipoIds: [e.suelto.id, 999999999] }))).status, 404);
    assert.equal((await prisma.equipo.findUniqueOrThrow({ where: { id: e.suelto.id } })).codigoQR, null);
  } finally { await limpiar(e); }
});

test('solo un admin puede generar QR', async () => {
  const e = await crearEscenario('permisos');
  try {
    assert.equal((await generarQr(pedir(e.supportToken, { equipoIds: [e.suelto.id] }))).status, 403);
    assert.equal((await prisma.equipo.findUniqueOrThrow({ where: { id: e.suelto.id } })).codigoQR, null);
  } finally { await limpiar(e); }
});
