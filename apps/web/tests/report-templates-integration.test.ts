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
import {
  GET as getPlatformTemplate,
  PUT as putPlatformTemplate,
} from '../src/app/api/platform/institutions/[id]/report-templates/[tipo]/route';
import { POST as previewPlatformTemplate } from '../src/app/api/platform/institutions/[id]/report-templates/[tipo]/preview/route';
import {
  GET as getAdminTemplate,
  PUT as putAdminTemplate,
} from '../src/app/api/admin/report-templates/[tipo]/route';
import { POST as previewAdminTemplate } from '../src/app/api/admin/report-templates/[tipo]/preview/route';

type Actor = { id: string; token: string };

async function createTenant(suffix: string) {
  return prisma.tenant.create({
    data: { status: TenantStatus.ACTIVE, slug: `rtpl-${suffix}`, nombre: `RTPL ${suffix}` },
  });
}

async function createUser(tenantId: string | null, rol: RolUsuario, suffix: string): Promise<Actor> {
  const user = await prisma.usuario.create({
    data: {
      tenantId,
      email: `rtpl-${rol.toLowerCase()}-${suffix}@example.test`,
      rol,
      nombre: rol,
      apellido: 'RTPL',
      rut: `rtpl-${rol}-${suffix}`,
      telefono: '900000000',
      activo: true,
      emailVerificado: true,
      accountState: UserAccountState.ACTIVE,
      authCredential: { create: { passwordHash: 'integration-not-used' } },
    },
  });
  const session = await issueAccessSession({
    kind: 'USER', id: user.id, tenantId, tenantAccessEpoch: tenantId ? 0 : null, role: user.rol, authEpoch: 0, email: user.email,
  });
  return { id: user.id, token: session.accessToken };
}

async function createCredential(tenantId: string, suffix: string): Promise<Actor> {
  const credencial = await prisma.credencialDocente.create({
    data: { tenantId, username: `rtpl-docente-${suffix}`, passwordHash: 'integration-not-used' },
  });
  const session = await issueAccessSession({
    kind: 'DESKTOP_CREDENTIAL', id: credencial.id, tenantId, tenantAccessEpoch: 0,
    role: 'DESKTOP_CREDENTIAL', authEpoch: 0, username: credencial.username,
  });
  return { id: credencial.id, token: session.accessToken };
}

type SimpleInit = { method?: string; headers?: Record<string, string>; body?: string };

function req(url: string, actor: Actor, init: SimpleInit = {}) {
  return new NextRequest(`http://localhost${url}`, {
    ...init,
    headers: { authorization: `Bearer ${actor.token}`, ...(init.headers ?? {}) },
  });
}

function putBody(body: Record<string, unknown>) {
  return {
    method: 'PUT',
    headers: { 'content-type': 'application/json', 'idempotency-key': randomUUID() },
    body: JSON.stringify(body),
  };
}

test('plantillas de reporte: CRUD superadmin, CAS, AuditLog, scope del admin y aislamiento por tenant', async () => {
  const suffix = `${Date.now()}-${process.pid}`;
  const tenantA = await createTenant(`a-${suffix}`);
  const tenantB = await createTenant(`b-${suffix}`);
  const superadmin = await createUser(null, RolUsuario.SUPERADMIN, suffix);
  const adminA = await createUser(tenantA.id, RolUsuario.ADMIN, `a-${suffix}`);
  const soporteA = await createUser(tenantA.id, RolUsuario.SOPORTE_TECNICO, `a-${suffix}`);
  const adminB = await createUser(tenantB.id, RolUsuario.ADMIN, `b-${suffix}`);

  // 1. Sin plantilla: GET devuelve plantilla null, columnas disponibles y titulo por defecto.
  const vacio = await getPlatformTemplate(
    req(`/api/platform/institutions/${tenantA.id}/report-templates/tickets`, superadmin),
    { params: Promise.resolve({ id: tenantA.id, tipo: 'tickets' }) },
  );
  assert.equal(vacio.status, 200);
  const vacioBody = await vacio.json();
  assert.equal(vacioBody.data.plantilla, null);
  assert.ok(vacioBody.data.columnasDisponibles.length > 0);
  assert.equal(vacioBody.data.tituloPorDefecto, 'Reporte de Tickets');

  // 2. El superadmin crea la plantilla del tenant A.
  const crear = await putPlatformTemplate(
    req(`/api/platform/institutions/${tenantA.id}/report-templates/tickets`, superadmin, putBody({
      titulo: 'Reporte oficial',
      encabezadoTexto: 'Depto. Informatica',
      columnas: ['estado', 'id'],
      expectedTemplateVersion: null,
    })),
    { params: Promise.resolve({ id: tenantA.id, tipo: 'tickets' }) },
  );
  assert.equal(crear.status, 200);
  const creada = await crear.json();
  assert.equal(creada.data.version, 1);
  assert.deepEqual(creada.data.columnas, ['estado', 'id']);

  const auditoria = await prisma.auditLog.findFirst({
    where: { tenantId: tenantA.id, entidad: 'TenantReportTemplate', accion: 'CREAR' },
    orderBy: { id: 'desc' },
  });
  assert.ok(auditoria, 'debe quedar una fila de AuditLog por la creacion de la plantilla');
  assert.equal(auditoria?.entidadId, 'TICKETS');

  // 3. CAS: reintentar con la version vieja (null) da 409, no pisa el cambio.
  const conflicto = await putPlatformTemplate(
    req(`/api/platform/institutions/${tenantA.id}/report-templates/tickets`, superadmin, putBody({
      titulo: 'Otra cosa',
      columnas: ['id'],
      expectedTemplateVersion: null,
    })),
    { params: Promise.resolve({ id: tenantA.id, tipo: 'tickets' }) },
  );
  assert.equal(conflicto.status, 409);
  const conflictoBody = await conflicto.json();
  assert.equal(conflictoBody.error.code, 'REPORT_TEMPLATE_VERSION_CONFLICT');

  // 4. El admin de la propia institucion puede leer y editar su plantilla (via la ruta de admin, sin tenantId en la URL).
  const leeAdmin = await getAdminTemplate(
    req('/api/admin/report-templates/tickets', adminA),
    { params: Promise.resolve({ tipo: 'tickets' }) },
  );
  assert.equal(leeAdmin.status, 200);
  const leeAdminBody = await leeAdmin.json();
  assert.equal(leeAdminBody.data.plantilla.titulo, 'Reporte oficial');

  const editaAdmin = await putAdminTemplate(
    req('/api/admin/report-templates/tickets', adminA, putBody({
      titulo: 'Editado por el admin del tenant',
      columnas: ['id', 'estado', 'prioridad'],
      expectedTemplateVersion: 1,
    })),
    { params: Promise.resolve({ tipo: 'tickets' }) },
  );
  assert.equal(editaAdmin.status, 200);
  const editaAdminBody = await editaAdmin.json();
  assert.equal(editaAdminBody.data.version, 2);
  assert.deepEqual(editaAdminBody.data.columnas, ['id', 'estado', 'prioridad']);

  // 5. Un soporte tecnico (no admin) no puede tocar la plantilla de su propio tenant.
  const soporteIntenta = await getAdminTemplate(
    req('/api/admin/report-templates/tickets', soporteA),
    { params: Promise.resolve({ tipo: 'tickets' }) },
  );
  assert.equal(soporteIntenta.status, 403);

  // 6. El admin de la institucion B no puede leer ni editar la plantilla de la institucion A
  // via la ruta de superadmin (no es superadmin, asi que se corta antes de llegar al tenantId del path).
  const bLeePlataforma = await getPlatformTemplate(
    req(`/api/platform/institutions/${tenantA.id}/report-templates/tickets`, adminB),
    { params: Promise.resolve({ id: tenantA.id, tipo: 'tickets' }) },
  );
  assert.equal(bLeePlataforma.status, 403);
  const bEditaPlataforma = await putPlatformTemplate(
    req(`/api/platform/institutions/${tenantA.id}/report-templates/tickets`, adminB, putBody({
      titulo: 'Intento ajeno',
      columnas: ['id'],
      expectedTemplateVersion: 2,
    })),
    { params: Promise.resolve({ id: tenantA.id, tipo: 'tickets' }) },
  );
  assert.equal(bEditaPlataforma.status, 403);

  // 7. La ruta de admin siempre resuelve el tenant de la sesion: el admin B edita "su" plantilla
  // y eso nunca toca la fila de A, aunque pida el mismo tipo de reporte.
  await putAdminTemplate(
    req('/api/admin/report-templates/tickets', adminB, putBody({
      titulo: 'Plantilla de B',
      columnas: ['id'],
      expectedTemplateVersion: null,
    })),
    { params: Promise.resolve({ tipo: 'tickets' }) },
  );
  const bTrasEditar = await prisma.tenantReportTemplate.findUnique({
    where: { tenantId_tipo: { tenantId: tenantB.id, tipo: 'TICKETS' } },
  });
  assert.equal(bTrasEditar?.titulo, 'Plantilla de B');
  const aSigueIgual = await prisma.tenantReportTemplate.findUnique({
    where: { tenantId_tipo: { tenantId: tenantA.id, tipo: 'TICKETS' } },
  });
  assert.equal(aSigueIgual?.titulo, 'Editado por el admin del tenant');
  assert.equal(aSigueIgual?.version, 2);

  // 8. La vista previa no persiste nada: genera un PDF con el borrador aunque no exista (o difiera de) la fila guardada.
  const previewAntes = await prisma.tenantReportTemplate.findUnique({
    where: { tenantId_tipo: { tenantId: tenantA.id, tipo: 'HISTORIAL_EQUIPOS' } },
  });
  assert.equal(previewAntes, null);
  const preview = await previewAdminTemplate(
    req('/api/admin/report-templates/historial-equipos/preview', adminA, putBody({
      titulo: 'Vista previa',
      columnas: ['fecha', 'accion'],
    })),
    { params: Promise.resolve({ tipo: 'historial-equipos' }) },
  );
  assert.equal(preview.status, 200);
  assert.equal(preview.headers.get('content-type'), 'application/pdf');
  const previewDespues = await prisma.tenantReportTemplate.findUnique({
    where: { tenantId_tipo: { tenantId: tenantA.id, tipo: 'HISTORIAL_EQUIPOS' } },
  });
  assert.equal(previewDespues, null, 'la vista previa no debe crear ni modificar la plantilla guardada');

  // 9. La vista previa del superadmin usa el mismo tenant del path y tampoco persiste.
  const previewSuperadmin = await previewPlatformTemplate(
    req(`/api/platform/institutions/${tenantA.id}/report-templates/tickets/preview`, superadmin, putBody({
      titulo: 'Vista previa superadmin',
      columnas: ['id'],
    })),
    { params: Promise.resolve({ id: tenantA.id, tipo: 'tickets' }) },
  );
  assert.equal(previewSuperadmin.status, 200);
  assert.equal(previewSuperadmin.headers.get('content-type'), 'application/pdf');
});

test('una credencial docente no puede leer, editar ni previsualizar la plantilla de su tenant', async () => {
  const suffix = `${Date.now()}-${process.pid}-credencial`;
  const tenant = await createTenant(suffix);
  const credencial = await createCredential(tenant.id, suffix);

  const lee = await getAdminTemplate(
    req('/api/admin/report-templates/tickets', credencial),
    { params: Promise.resolve({ tipo: 'tickets' }) },
  );
  assert.equal(lee.status, 403);

  const edita = await putAdminTemplate(
    req('/api/admin/report-templates/tickets', credencial, putBody({
      titulo: 'No deberia poder',
      columnas: ['id'],
      expectedTemplateVersion: null,
    })),
    { params: Promise.resolve({ tipo: 'tickets' }) },
  );
  assert.equal(edita.status, 403);

  const previsualiza = await previewAdminTemplate(
    req('/api/admin/report-templates/tickets/preview', credencial, putBody({
      titulo: 'No deberia poder',
      columnas: ['id'],
    })),
    { params: Promise.resolve({ tipo: 'tickets' }) },
  );
  assert.equal(previsualiza.status, 403);
});

test('un tipo de reporte invalido en la URL da 404, no 500', async () => {
  const suffix = `${Date.now()}-${process.pid}-invalido`;
  const tenant = await createTenant(suffix);
  const admin = await createUser(tenant.id, RolUsuario.ADMIN, suffix);

  const respuesta = await getAdminTemplate(
    req('/api/admin/report-templates/no-existe', admin),
    { params: Promise.resolve({ tipo: 'no-existe' }) },
  );
  assert.equal(respuesta.status, 404);
});
