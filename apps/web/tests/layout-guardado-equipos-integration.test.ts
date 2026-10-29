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
import { issueAccessSession } from '../src/lib/auth/session';
import { prisma } from '../src/lib/prisma';
import { PUT as putLaboratorio } from '../src/app/api/laboratorios/[id]/route';

/**
 * Ticket "layout-guardado-no-desasigna": `handleSave` del editor de layout
 * desasignaba TODOS los equipos del laboratorio con un bucle de PUT desde el
 * navegador, sin confirmacion y sin atomicidad (si fallaba a la mitad, el
 * laboratorio quedaba a medio desasignar). El arreglo deja que
 * `PUT /api/laboratorios/[id]` con `layoutJson` sea el UNICO comando: esta
 * suite cubre que ese comando (`applyAuthoritativeEquipmentLayout`) hace la
 * reconciliacion completa -- historial, CAS, rollback atomico -- igual sin
 * cambios, cuando desasigna, cuando el equipo desasignado porta la
 * credencial de una sala, y cuando una parte del payload es invalida.
 */

async function crearEscenario(etiqueta: string) {
  const suffix = `${etiqueta}-${Date.now()}-${process.pid}-${Math.floor(Math.random() * 1e6)}`;
  const tenant = await prisma.tenant.create({
    data: { status: TenantStatus.ACTIVE, slug: `layout-${suffix}`, nombre: `Layout ${suffix}` },
  });
  const admin = await prisma.usuario.create({
    data: {
      tenantId: tenant.id, email: `layout-admin-${suffix}@example.test`, nombre: 'Admin', apellido: 'Layout',
      rut: `LAYOUT-${suffix}`, telefono: '900000000', rol: RolUsuario.ADMIN, activo: true,
      accountState: UserAccountState.ACTIVE, emailVerificado: true,
      authCredential: { create: { passwordHash: 'integration-not-used' } },
    },
  });
  const adminSession = await issueAccessSession({
    kind: 'USER', id: admin.id, tenantId: tenant.id, tenantAccessEpoch: 0, role: admin.rol, authEpoch: 0, email: admin.email,
  });
  const credential = await prisma.credencialDocente.create({
    data: { tenantId: tenant.id, username: `layout-sala-${suffix}`, passwordHash: 'integration-not-used' },
  });
  const tipoEstudiante = await prisma.tipoEquipo.create({ data: { tenantId: tenant.id, nombre: `Estudiante ${suffix}`, allowLaboratorio: true } });
  const tipoDocente = await prisma.tipoEquipo.create({ data: { tenantId: tenant.id, nombre: `Docente ${suffix}`, allowLaboratorio: true } });

  // Layout 2x1: slot ESTUDIANTE con equipoEstudiante, slot DOCENTE con el
  // equipo que porta la credencial de la sala (igual que el equipo 6 del
  // incidente real).
  const equipoEstudiante = await prisma.equipo.create({
    data: { tenantId: tenant.id, tipoId: tipoEstudiante.id, codigoQR: `EST-${suffix}`, rol: 'ESTUDIANTE' },
  });
  const equipoDocente = await prisma.equipo.create({
    data: { tenantId: tenant.id, tipoId: tipoDocente.id, codigoQR: `DOC-${suffix}`, rol: 'DOCENTE', credencialDocenteId: credential.id },
  });

  const layoutInicial = [
    [
      { id: '0-0', x: 0, y: 0, type: 'ESTUDIANTE', equipoId: equipoEstudiante.id },
      { id: '1-0', x: 1, y: 0, type: 'DOCENTE', equipoId: equipoDocente.id },
    ],
  ];
  const laboratorioCreado = await prisma.laboratorio.create({ data: { tenantId: tenant.id, nombre: `Lab ${suffix}` } });
  const laboratorio = await prisma.laboratorio.update({
    where: { id: laboratorioCreado.id },
    data: { layoutJson: layoutInicial },
  });
  await prisma.equipo.update({ where: { id: equipoEstudiante.id }, data: { laboratorioId: laboratorio.id, estadoOperativo: 'ACTIVO' } });
  await prisma.equipo.update({ where: { id: equipoDocente.id }, data: { laboratorioId: laboratorio.id, estadoOperativo: 'ACTIVO' } });
  const labFinal = await prisma.laboratorio.findUniqueOrThrow({ where: { id: laboratorio.id } });

  return { tenant, admin, adminToken: adminSession.accessToken, credential, tipoEstudiante, tipoDocente, equipoEstudiante, equipoDocente, laboratorio: labFinal, layoutInicial };
}

type Escenario = Awaited<ReturnType<typeof crearEscenario>>;

async function limpiar(e: Escenario) {
  await prisma.idempotencyRecord.deleteMany({ where: { principalId: e.admin.id } });
  await prisma.eventDelivery.deleteMany({ where: { event: { tenantId: e.tenant.id } } });
  await prisma.domainEvent.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.auditLog.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.historialEquipo.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.equipo.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.tipoEquipo.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.laboratorio.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.authCredential.deleteMany({ where: { userId: e.admin.id } });
  await prisma.usuario.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.credencialDocente.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.tenant.delete({ where: { id: e.tenant.id } });
}

const pedir = (id: number, token: string, body: unknown) =>
  new NextRequest(`http://localhost/api/laboratorios/${id}`, {
    method: 'PUT',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', 'idempotency-key': randomUUID() },
    body: JSON.stringify(body),
  });

const put = (e: Escenario, body: unknown) => putLaboratorio(pedir(e.laboratorio.id, e.adminToken, body), { params: { id: String(e.laboratorio.id) } });

const cuerpo = async (response: Response) => (await response.json()) as { data?: any; error?: { code?: string; message?: string } };

test('PUT con el mismo layoutJson no desasigna ni toca ningun equipo', async () => {
  const e = await crearEscenario('sin-cambios');
  try {
    const response = await put(e, { layoutJson: e.layoutInicial });
    const payload = await cuerpo(response);
    assert.equal(response.status, 200, JSON.stringify(payload));

    const estudiante = await prisma.equipo.findUniqueOrThrow({ where: { id: e.equipoEstudiante.id } });
    const docente = await prisma.equipo.findUniqueOrThrow({ where: { id: e.equipoDocente.id } });
    assert.equal(estudiante.laboratorioId, e.laboratorio.id);
    assert.equal(estudiante.estadoOperativo, 'ACTIVO');
    assert.equal(docente.laboratorioId, e.laboratorio.id);
    assert.equal(docente.estadoOperativo, 'ACTIVO');
    assert.equal(docente.credencialDocenteId, e.credential.id);

    const historial = await prisma.historialEquipo.count({ where: { tenantId: e.tenant.id } });
    assert.equal(historial, 0, 'un guardado sin cambios no debe dejar rastro en el historial');
  } finally {
    await limpiar(e);
  }
});

test('PUT con un layoutJson que ya no referencia los equipos los desasigna atomicamente, incluido el de la credencial de sala', async () => {
  const e = await crearEscenario('desasigna');
  try {
    // Simula lo que hacia el editor de layout: un grid regenerado (resize,
    // preset, "Limpiar Todo") que ya no trae equipoId en ningun slot.
    const layoutSinEquipos = [
      [
        { id: '0-0', x: 0, y: 0, type: 'ESTUDIANTE' },
        { id: '1-0', x: 1, y: 0, type: 'DOCENTE' },
      ],
    ];
    const response = await put(e, { layoutJson: layoutSinEquipos });
    const payload = await cuerpo(response);
    assert.equal(response.status, 200, JSON.stringify(payload));

    const estudiante = await prisma.equipo.findUniqueOrThrow({ where: { id: e.equipoEstudiante.id } });
    const docente = await prisma.equipo.findUniqueOrThrow({ where: { id: e.equipoDocente.id } });
    assert.equal(estudiante.laboratorioId, null);
    assert.equal(estudiante.estadoOperativo, 'INACTIVO');
    assert.equal(docente.laboratorioId, null);
    assert.equal(docente.estadoOperativo, 'INACTIVO');
    // La credencial de la sala sigue apuntando al equipo: es justo lo que
    // deja a la sala sin espacio (CREDENCIAL_SIN_EQUIPO), no un borrado de
    // la credencial misma.
    assert.equal(docente.credencialDocenteId, e.credential.id);

    const historial = await prisma.historialEquipo.findMany({ where: { tenantId: e.tenant.id }, orderBy: { equipoId: 'asc' } });
    const porEquipo = new Map(historial.filter((h) => h.accion === 'DESASIGNADO').map((h) => [h.equipoId, h]));
    assert.equal(porEquipo.size, 2);
    const historialDocente = porEquipo.get(e.equipoDocente.id);
    assert.ok(historialDocente);
    assert.equal(historialDocente?.laboratorioAnteriorId, e.laboratorio.id);
    assert.equal(historialDocente?.laboratorioNuevoId, null);

    const labActualizado = await prisma.laboratorio.findUniqueOrThrow({ where: { id: e.laboratorio.id } });
    assert.equal(labActualizado.version, e.laboratorio.version + 1);
    assert.deepEqual(labActualizado.layoutJson, layoutSinEquipos);
  } finally {
    await limpiar(e);
  }
});

test('PUT con un slot incompatible (equipo ESTUDIANTE en slot DOCENTE) da 409 y no deja nada a medias', async () => {
  const e = await crearEscenario('rollback');
  try {
    // El equipo estudiante no puede ir en un slot DOCENTE (su rol no calza):
    // el comando entero debe rechazarse, y el equipo docente -- que en este
    // mismo payload SI se desasignaba -- no debe quedar desasignado solo.
    const layoutInvalido = [
      [
        { id: '0-0', x: 0, y: 0, type: 'DOCENTE', equipoId: e.equipoEstudiante.id },
        { id: '1-0', x: 1, y: 0, type: 'PASILLO' },
      ],
    ];
    const response = await put(e, { layoutJson: layoutInvalido });
    const payload = await cuerpo(response);
    assert.equal(response.status, 409, JSON.stringify(payload));
    assert.equal(payload.error?.code, 'CONFLICT');

    const estudiante = await prisma.equipo.findUniqueOrThrow({ where: { id: e.equipoEstudiante.id } });
    const docente = await prisma.equipo.findUniqueOrThrow({ where: { id: e.equipoDocente.id } });
    // Nada cambio: ni el equipo que violaba la regla ni el que se iba a
    // desasignar en el mismo payload (ambos seguian en el laboratorio).
    assert.equal(estudiante.laboratorioId, e.laboratorio.id);
    assert.equal(docente.laboratorioId, e.laboratorio.id);
    assert.equal(docente.estadoOperativo, 'ACTIVO');

    const labSinCambios = await prisma.laboratorio.findUniqueOrThrow({ where: { id: e.laboratorio.id } });
    assert.equal(labSinCambios.version, e.laboratorio.version);
    assert.deepEqual(labSinCambios.layoutJson, e.layoutInicial);

    const historial = await prisma.historialEquipo.count({ where: { tenantId: e.tenant.id } });
    assert.equal(historial, 0, 'un comando rechazado no debe dejar historial parcial');
  } finally {
    await limpiar(e);
  }
});
