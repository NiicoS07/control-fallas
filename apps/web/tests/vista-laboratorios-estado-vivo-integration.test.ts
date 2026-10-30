import assert from 'node:assert/strict';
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
import { GET as getLaboratorios } from '../src/app/api/laboratorios/route';
import { GET as getAulas } from '../src/app/api/aulas/route';
import { GET as getPisos } from '../src/app/api/pisos/route';
import { GET as getPiso } from '../src/app/api/pisos/[id]/route';

/**
 * Ticket "vista-laboratorios-estado-vivo": `GET /api/laboratorios` (y sus
 * analogos `/api/aulas`, `/api/pisos`, `/api/pisos/[id]`) devolvian
 * `layoutJson` tal cual estaba guardado, con el snapshot del equipo embebido
 * del ultimo guardado del layout del editor. Cuando el estado de un equipo
 * cambiaba por otra via (reportar falla, reparar) sin volver a guardar el
 * layout, la lista seguia mostrando el estado viejo para siempre, incluso
 * con F5. Esta suite cubre que la lista hidrata cada slot con el estado vivo
 * del equipo, sin N+1, respetando el tenant.
 */

async function crearEscenario(etiqueta: string) {
  const suffix = `${etiqueta}-${Date.now()}-${process.pid}-${Math.floor(Math.random() * 1e6)}`;
  const tenant = await prisma.tenant.create({
    data: { status: TenantStatus.ACTIVE, slug: `vista-${suffix}`, nombre: `Vista ${suffix}` },
  });
  const admin = await prisma.usuario.create({
    data: {
      tenantId: tenant.id, email: `vista-admin-${suffix}@example.test`, nombre: 'Admin', apellido: 'Vista',
      rut: `VISTA-${suffix}`, telefono: '900000000', rol: RolUsuario.ADMIN, activo: true,
      accountState: UserAccountState.ACTIVE, emailVerificado: true,
      authCredential: { create: { passwordHash: 'integration-not-used' } },
    },
  });
  const adminSession = await issueAccessSession({
    kind: 'USER', id: admin.id, tenantId: tenant.id, tenantAccessEpoch: 0, role: admin.rol, authEpoch: 0, email: admin.email,
  });
  const tipo = await prisma.tipoEquipo.create({ data: { tenantId: tenant.id, nombre: `Tipo ${suffix}`, allowLaboratorio: true, allowAula: true } });
  const piso = await prisma.piso.create({ data: { tenantId: tenant.id, nombre: `Piso ${suffix}`, numero: 1, tipo: 'LABORATORIO' } });

  const equipoLab = await prisma.equipo.create({
    data: { tenantId: tenant.id, tipoId: tipo.id, codigoQR: `LAB-${suffix}`, rol: 'ESTUDIANTE', estadoTecnico: 'OK', estadoOperativo: 'ACTIVO' },
  });
  const laboratorioCreado = await prisma.laboratorio.create({ data: { tenantId: tenant.id, nombre: `Lab ${suffix}`, pisoId: piso.id } });
  const layoutLab = [[{ id: '0-0', x: 0, y: 0, type: 'ESTUDIANTE', equipoId: equipoLab.id, equipo: { id: equipoLab.id, estadoTecnico: 'OK', estadoOperativo: 'ACTIVO' } }]];
  const laboratorio = await prisma.laboratorio.update({ where: { id: laboratorioCreado.id }, data: { layoutJson: layoutLab } });
  await prisma.equipo.update({ where: { id: equipoLab.id }, data: { laboratorioId: laboratorio.id } });

  const equipoAula = await prisma.equipo.create({
    data: { tenantId: tenant.id, tipoId: tipo.id, codigoQR: `AULA-${suffix}`, rol: 'ESTUDIANTE', estadoTecnico: 'OK', estadoOperativo: 'ACTIVO' },
  });
  const aulaCreada = await prisma.aula.create({ data: { tenantId: tenant.id, nombre: `Aula ${suffix}`, pisoId: piso.id } });
  const layoutAula = [[{ id: '0-0', x: 0, y: 0, type: 'ESTUDIANTE', equipoId: equipoAula.id, equipo: { id: equipoAula.id, estadoTecnico: 'OK', estadoOperativo: 'ACTIVO' } }]];
  const aula = await prisma.aula.update({ where: { id: aulaCreada.id }, data: { layoutJson: layoutAula } });
  await prisma.equipo.update({ where: { id: equipoAula.id }, data: { aulaId: aula.id } });

  // Laboratorio sin equipos: no debe romper la hidratacion por lotes.
  const laboratorioVacio = await prisma.laboratorio.create({
    data: { tenantId: tenant.id, nombre: `Lab vacio ${suffix}`, pisoId: piso.id, layoutJson: [[{ id: '0-0', x: 0, y: 0, type: 'VACIO' }]] },
  });

  return { tenant, admin, adminToken: adminSession.accessToken, piso, laboratorio, aula, laboratorioVacio, equipoLab, equipoAula };
}

type Escenario = Awaited<ReturnType<typeof crearEscenario>>;

async function limpiar(e: Escenario) {
  await prisma.auditLog.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.equipo.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.tipoEquipo.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.laboratorio.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.aula.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.piso.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.authCredential.deleteMany({ where: { userId: e.admin.id } });
  await prisma.usuario.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.tenant.delete({ where: { id: e.tenant.id } });
}

const pedir = (urlPath: string, token: string) =>
  new NextRequest(`http://localhost${urlPath}`, { headers: { authorization: `Bearer ${token}` } });

const cuerpo = async (response: Response) => (await response.json()) as { data?: any; error?: { code?: string; message?: string } };

function slotEquipo(layoutJson: any, equipoId: number) {
  return layoutJson.flat().find((slot: any) => slot?.equipoId === equipoId)?.equipo;
}

test('GET /api/laboratorios: la lista refleja el estado vivo del equipo tras cambiarlo sin tocar el layout', async () => {
  const e = await crearEscenario('labs');
  try {
    await prisma.equipo.update({ where: { id: e.equipoLab.id }, data: { estadoTecnico: 'FALLA_REPORTADA', version: { increment: 1 } } });

    const response = await getLaboratorios(pedir('/api/laboratorios', e.adminToken));
    const body = await cuerpo(response);
    assert.equal(response.status, 200, JSON.stringify(body));

    const labs: any[] = body.data;
    const labConEquipo = labs.find((l) => l.id === e.laboratorio.id);
    assert.ok(labConEquipo, 'el laboratorio con equipo debe venir en la lista');
    const equipoHidratado = slotEquipo(labConEquipo.layoutJson, e.equipoLab.id);
    assert.ok(equipoHidratado, 'el slot debe traer el equipo hidratado');
    assert.equal(equipoHidratado.estadoTecnico, 'FALLA_REPORTADA', 'debe reflejar el estado vivo, no el snapshot guardado (OK)');

    const labVacio = labs.find((l) => l.id === e.laboratorioVacio.id);
    assert.ok(labVacio, 'un laboratorio sin equipos en su layout no debe romper la hidratacion por lotes');
    assert.deepEqual(labVacio.layoutJson, e.laboratorioVacio.layoutJson);
  } finally {
    await limpiar(e);
  }
});

test('GET /api/aulas: la lista refleja el estado vivo del equipo tras cambiarlo sin tocar el layout', async () => {
  const e = await crearEscenario('aulas');
  try {
    await prisma.equipo.update({ where: { id: e.equipoAula.id }, data: { estadoTecnico: 'EN_REPARACION', version: { increment: 1 } } });

    const response = await getAulas(pedir('/api/aulas', e.adminToken));
    const body = await cuerpo(response);
    assert.equal(response.status, 200, JSON.stringify(body));

    const aulas: any[] = body.data;
    const aulaConEquipo = aulas.find((a) => a.id === e.aula.id);
    assert.ok(aulaConEquipo);
    const equipoHidratado = slotEquipo(aulaConEquipo.layoutJson, e.equipoAula.id);
    assert.ok(equipoHidratado);
    assert.equal(equipoHidratado.estadoTecnico, 'EN_REPARACION');
  } finally {
    await limpiar(e);
  }
});

test('GET /api/pisos: los laboratorios y aulas embebidos tambien vienen con layoutJson hidratado', async () => {
  const e = await crearEscenario('pisos');
  try {
    await prisma.equipo.update({ where: { id: e.equipoLab.id }, data: { estadoTecnico: 'REPARADO', version: { increment: 1 } } });
    await prisma.equipo.update({ where: { id: e.equipoAula.id }, data: { estadoOperativo: 'DADO_BAJA', version: { increment: 1 } } });

    const response = await getPisos(pedir('/api/pisos', e.adminToken));
    const body = await cuerpo(response);
    assert.equal(response.status, 200, JSON.stringify(body));

    const piso = (body.data as any[]).find((p) => p.id === e.piso.id);
    assert.ok(piso);
    const lab = piso.laboratorios.find((l: any) => l.id === e.laboratorio.id);
    const aula = piso.aulas.find((a: any) => a.id === e.aula.id);
    assert.equal(slotEquipo(lab.layoutJson, e.equipoLab.id).estadoTecnico, 'REPARADO');
    assert.equal(slotEquipo(aula.layoutJson, e.equipoAula.id).estadoOperativo, 'DADO_BAJA');
  } finally {
    await limpiar(e);
  }
});

test('GET /api/pisos/[id]: el detalle del piso tambien hidrata el layoutJson de sus espacios', async () => {
  const e = await crearEscenario('piso-detalle');
  try {
    await prisma.equipo.update({ where: { id: e.equipoLab.id }, data: { estadoTecnico: 'FALLA_REPORTADA', version: { increment: 1 } } });

    const response = await getPiso(pedir(`/api/pisos/${e.piso.id}`, e.adminToken), { params: { id: String(e.piso.id) } });
    const body = await cuerpo(response);
    assert.equal(response.status, 200, JSON.stringify(body));

    const lab = body.data.laboratorios.find((l: any) => l.id === e.laboratorio.id);
    assert.equal(slotEquipo(lab.layoutJson, e.equipoLab.id).estadoTecnico, 'FALLA_REPORTADA');
  } finally {
    await limpiar(e);
  }
});

test('GET /api/laboratorios: un laboratorio de otro tenant no se mezcla ni es usado para hidratar', async () => {
  const a = await crearEscenario('tenant-a');
  const b = await crearEscenario('tenant-b');
  try {
    await prisma.equipo.update({ where: { id: a.equipoLab.id }, data: { estadoTecnico: 'FALLA_REPORTADA', version: { increment: 1 } } });
    await prisma.equipo.update({ where: { id: b.equipoLab.id }, data: { estadoTecnico: 'EN_REPARACION', version: { increment: 1 } } });

    const response = await getLaboratorios(pedir('/api/laboratorios', a.adminToken));
    const body = await cuerpo(response);
    assert.equal(response.status, 200, JSON.stringify(body));

    const labs: any[] = body.data;
    assert.ok(labs.every((l) => l.tenantId === a.tenant.id), 'la lista de un tenant no debe traer laboratorios de otro');
    assert.equal(labs.find((l) => l.id === b.laboratorio.id), undefined);

    const labA = labs.find((l) => l.id === a.laboratorio.id);
    assert.equal(slotEquipo(labA.layoutJson, a.equipoLab.id).estadoTecnico, 'FALLA_REPORTADA');
  } finally {
    await limpiar(a);
    await limpiar(b);
  }
});
