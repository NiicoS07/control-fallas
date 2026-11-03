import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { config as loadEnv } from 'dotenv';

const testDir = path.dirname(fileURLToPath(import.meta.url));
loadEnv({ path: path.resolve(testDir, '../.env.local') });
loadEnv({ path: path.resolve(testDir, '../.env') });

import { ClaseMantencion, Prisma, RolUsuario, TenantStatus, UserAccountState } from '@prisma/client';
import { NextRequest } from 'next/server';
import { ApiError } from '../src/lib/api/rest';
import { traducirFkDeEspacio } from '../src/lib/api/space-command';
import { issueAccessSession } from '../src/lib/auth/session';
import { prisma } from '../src/lib/prisma';
import { DELETE as borrarLaboratorio } from '../src/app/api/laboratorios/[id]/route';
import { DELETE as borrarAula } from '../src/app/api/aulas/[id]/route';

/**
 * Borrar un espacio con historial.
 *
 * Las FK de `RegistroMantencion` y `RespuestaRequerimientos` hacia
 * `Laboratorio` y `Aula` son `RESTRICT` — decisión del usuario, para preservar
 * el histórico en vez de borrarlo en cascada. Antes de estas guardas la FK
 * salía como error crudo y la ruta respondía 500; estas pruebas fijan el 409
 * con su código y sus conteos, y que un espacio sin referencias siga
 * borrándose igual que siempre.
 */

const VENTANA = {
  fechaApertura: new Date('2027-01-05T12:00:00.000Z'),
  fechaLimite: new Date('2027-03-31T12:00:00.000Z'),
};

async function createAdmin(tenantId: string, suffix: string) {
  const user = await prisma.usuario.create({
    data: {
      tenantId,
      email: `esp-admin-${suffix}@example.test`,
      rol: RolUsuario.ADMIN,
      nombre: 'Admin',
      apellido: 'Espacios',
      rut: `esp-admin-${suffix}`,
      telefono: '900000000',
      activo: true,
      emailVerificado: true,
      accountState: UserAccountState.ACTIVE,
      authCredential: { create: { passwordHash: 'integration-not-used' } },
    },
  });
  const session = await issueAccessSession({
    kind: 'USER', id: user.id, tenantId, tenantAccessEpoch: 0, role: user.rol, authEpoch: 0, email: user.email,
  });
  return { id: user.id, token: session.accessToken };
}

function deleteRequest(url: string, token: string) {
  return new NextRequest(url, {
    method: 'DELETE',
    headers: { authorization: `Bearer ${token}`, 'idempotency-key': randomUUID() },
  });
}

async function seedTenant(label: string, suffix: string) {
  const tenant = await prisma.tenant.create({
    data: { status: TenantStatus.ACTIVE, slug: `esp-${label}-${suffix}`, nombre: `Esp ${label} ${suffix}` },
  });
  const laboratorio = await prisma.laboratorio.create({
    data: { tenantId: tenant.id, nombre: `Lab ${label}`, numero: '503' },
  });
  const aula = await prisma.aula.create({ data: { tenantId: tenant.id, nombre: `Aula ${label}`, numero: '201' } });
  return { tenant, laboratorio, aula };
}

async function cleanupTenant(tenantId: string) {
  await prisma.eventDelivery.deleteMany({ where: { tenantId } });
  await prisma.domainEvent.deleteMany({ where: { tenantId } });
  await prisma.auditLog.deleteMany({ where: { tenantId } });
  await prisma.lineaRequerimiento.deleteMany({ where: { tenantId } });
  await prisma.respuestaRequerimientos.deleteMany({ where: { tenantId } });
  await prisma.campanaRequerimientos.deleteMany({ where: { tenantId } });
  await prisma.registroMantencion.deleteMany({ where: { tenantId } });
  await prisma.categoriaMantencion.deleteMany({ where: { tenantId } });
  await prisma.aula.deleteMany({ where: { tenantId } });
  await prisma.laboratorio.deleteMany({ where: { tenantId } });
  await prisma.usuario.deleteMany({ where: { tenantId } });
  await prisma.tenant.delete({ where: { id: tenantId } });
}

/** Una campaña abierta con la respuesta de un espacio, escrita directo para no depender de las rutas de requerimientos. */
async function conRespuestaDeRequerimientos(
  tenantId: string,
  espacio: { laboratorioId?: number; aulaId?: number },
  lineas = 1,
) {
  const campana = await prisma.campanaRequerimientos.create({
    data: { tenantId, periodo: '2027-1', estado: 'ABIERTA', ...VENTANA },
  });
  const respuesta = await prisma.respuestaRequerimientos.create({
    data: { tenantId, campanaId: campana.id, estado: 'CARGADA', ...espacio },
  });
  for (let i = 0; i < lineas; i += 1) {
    await prisma.lineaRequerimiento.create({
      data: { tenantId, respuestaId: respuesta.id, tipo: 'SOFTWARE', descripcion: `Office ${i}`, cantidad: 1 },
    });
  }
  return { campana, respuesta };
}

test('espacios: un laboratorio con respuestas de requerimientos no se borra, y el error dice por que', async () => {
  const suffix = `${Date.now()}-${process.pid}-lab-req`;
  const { tenant, laboratorio } = await seedTenant('lab-req', suffix);
  try {
    const admin = await createAdmin(tenant.id, suffix);
    await conRespuestaDeRequerimientos(tenant.id, { laboratorioId: laboratorio.id }, 2);

    const respuesta = await borrarLaboratorio(
      deleteRequest(`http://localhost/api/laboratorios/${laboratorio.id}`, admin.token),
      { params: { id: String(laboratorio.id) } },
    );
    // Antes de la guarda esto era un 500 crudo de la FK.
    assert.equal(respuesta.status, 409);
    const cuerpo = await respuesta.json();
    assert.equal(cuerpo.error.code, 'ESPACIO_CON_REQUERIMIENTOS');
    assert.match(cuerpo.error.message, /requerimientos cargados/);
    assert.match(cuerpo.error.message, /historico/);
    // Los dos conteos viajan siempre, para que la pantalla pueda decir cuanto
    // hay de cada cosa y no solo lo primero que fallo.
    assert.deepEqual(cuerpo.error.details, { requerimientos: 1, mantenciones: 0 });

    // Y el laboratorio sigue ahi, con su historial intacto.
    assert.ok(await prisma.laboratorio.findFirst({ where: { tenantId: tenant.id, id: laboratorio.id } }));
    assert.equal(await prisma.respuestaRequerimientos.count({ where: { tenantId: tenant.id } }), 1);
    assert.equal(await prisma.lineaRequerimiento.count({ where: { tenantId: tenant.id } }), 2);
  } finally {
    await cleanupTenant(tenant.id);
  }
});

test('espacios: un laboratorio con registros de mantencion no se borra', async () => {
  const suffix = `${Date.now()}-${process.pid}-lab-mant`;
  const { tenant, laboratorio } = await seedTenant('lab-mant', suffix);
  try {
    const admin = await createAdmin(tenant.id, suffix);
    const categoria = await prisma.categoriaMantencion.create({
      data: { tenantId: tenant.id, nombre: 'Software faltante' },
    });
    await prisma.registroMantencion.createMany({
      data: [1, 2, 3].map((n) => ({
        tenantId: tenant.id, categoriaId: categoria.id, laboratorioId: laboratorio.id,
        clase: ClaseMantencion.MANTENCION, descripcion: `Trabajo ${n}`,
        autorId: admin.id, autorNombre: 'Admin Espacios',
      })),
    });

    const respuesta = await borrarLaboratorio(
      deleteRequest(`http://localhost/api/laboratorios/${laboratorio.id}`, admin.token),
      { params: { id: String(laboratorio.id) } },
    );
    assert.equal(respuesta.status, 409);
    const cuerpo = await respuesta.json();
    assert.equal(cuerpo.error.code, 'ESPACIO_CON_MANTENCIONES');
    assert.match(cuerpo.error.message, /registros de mantencion/);
    assert.deepEqual(cuerpo.error.details, { requerimientos: 0, mantenciones: 3 });

    assert.ok(await prisma.laboratorio.findFirst({ where: { tenantId: tenant.id, id: laboratorio.id } }));
    assert.equal(await prisma.registroMantencion.count({ where: { tenantId: tenant.id } }), 3);
  } finally {
    await cleanupTenant(tenant.id);
  }
});

test('espacios: con las dos referencias manda el mensaje de requerimientos, pero los conteos van completos', async () => {
  const suffix = `${Date.now()}-${process.pid}-lab-ambos`;
  const { tenant, laboratorio } = await seedTenant('lab-ambos', suffix);
  try {
    const admin = await createAdmin(tenant.id, suffix);
    const categoria = await prisma.categoriaMantencion.create({
      data: { tenantId: tenant.id, nombre: 'Drivers' },
    });
    await prisma.registroMantencion.create({
      data: {
        tenantId: tenant.id, categoriaId: categoria.id, laboratorioId: laboratorio.id,
        clase: ClaseMantencion.REPARACION, descripcion: 'Cambie el cable',
        autorId: admin.id, autorNombre: 'Admin Espacios',
      },
    });
    await conRespuestaDeRequerimientos(tenant.id, { laboratorioId: laboratorio.id });

    const respuesta = await borrarLaboratorio(
      deleteRequest(`http://localhost/api/laboratorios/${laboratorio.id}`, admin.token),
      { params: { id: String(laboratorio.id) } },
    );
    assert.equal(respuesta.status, 409);
    const cuerpo = await respuesta.json();
    assert.equal(cuerpo.error.code, 'ESPACIO_CON_REQUERIMIENTOS');
    assert.deepEqual(cuerpo.error.details, { requerimientos: 1, mantenciones: 1 });
  } finally {
    await cleanupTenant(tenant.id);
  }
});

test('espacios: un aula con respuestas de requerimientos no se borra', async () => {
  const suffix = `${Date.now()}-${process.pid}-aula-req`;
  const { tenant, aula } = await seedTenant('aula-req', suffix);
  try {
    const admin = await createAdmin(tenant.id, suffix);
    await conRespuestaDeRequerimientos(tenant.id, { aulaId: aula.id });

    const respuesta = await borrarAula(
      deleteRequest(`http://localhost/api/aulas/${aula.id}`, admin.token),
      { params: { id: String(aula.id) } },
    );
    assert.equal(respuesta.status, 409);
    const cuerpo = await respuesta.json();
    assert.equal(cuerpo.error.code, 'ESPACIO_CON_REQUERIMIENTOS');
    assert.match(cuerpo.error.message, /^El aula/, 'el mensaje nombra el aula, no el laboratorio');
    // Las mantenciones solo apuntan a laboratorios, asi que para un aula ese
    // conteo es siempre 0 y ni se consulta.
    assert.deepEqual(cuerpo.error.details, { requerimientos: 1, mantenciones: 0 });

    assert.ok(await prisma.aula.findFirst({ where: { tenantId: tenant.id, id: aula.id } }));
  } finally {
    await cleanupTenant(tenant.id);
  }
});

test('espacios: sin referencias, borrar un laboratorio y un aula sigue funcionando igual', async () => {
  const suffix = `${Date.now()}-${process.pid}-libre`;
  const { tenant, laboratorio, aula } = await seedTenant('libre', suffix);
  try {
    const admin = await createAdmin(tenant.id, suffix);

    const borradoLab = await borrarLaboratorio(
      deleteRequest(`http://localhost/api/laboratorios/${laboratorio.id}`, admin.token),
      { params: { id: String(laboratorio.id) } },
    );
    assert.equal(borradoLab.status, 204, 'la guarda no puede romper el borrado normal');
    assert.equal(await prisma.laboratorio.count({ where: { tenantId: tenant.id, id: laboratorio.id } }), 0);

    const borradoAula = await borrarAula(
      deleteRequest(`http://localhost/api/aulas/${aula.id}`, admin.token),
      { params: { id: String(aula.id) } },
    );
    assert.equal(borradoAula.status, 204);
    assert.equal(await prisma.aula.count({ where: { tenantId: tenant.id, id: aula.id } }), 0);

    // El borrado sigue emitiendo su evento de dominio, como antes.
    assert.equal(
      await prisma.domainEvent.count({
        where: { tenantId: tenant.id, aggregateType: { in: ['LABORATORY', 'CLASSROOM'] } },
      }),
      2,
    );
  } finally {
    await cleanupTenant(tenant.id);
  }
});

/**
 * La red de seguridad de la carrera, probada sobre el traductor y no sobre una
 * carrera real: entre el conteo de la guarda y el `delete` hay una ventana en
 * la que otra transacción puede insertar una respuesta. Provocarla de verdad no
 * es determinista — bajo Serializable lo más probable es que Postgres aborte
 * por serialización (que `withIdempotency` reintenta, y en el reintento la
 * guarda ya cuenta la fila nueva) y no por la FK —, así que lo que se fija acá
 * es que si la FK **sí** salta, el P2003 no llegue al cliente como un 500.
 */
test('espacios: un P2003 de la FK se traduce al mismo 409 y no a un 500', () => {
  const p2003 = (constraint: string) =>
    new Prisma.PrismaClientKnownRequestError('Foreign key constraint failed', {
      code: 'P2003', clientVersion: 'test', meta: { field_name: constraint },
    });

  for (const [constraint, codigo] of [
    ['RespuestaRequerimientos_tenantId_laboratorioId_fkey (index)', 'ESPACIO_CON_REQUERIMIENTOS'],
    ['RegistroMantencion_tenantId_laboratorioId_fkey (index)', 'ESPACIO_CON_MANTENCIONES'],
    // Una constraint que no se reconoce cae al 409 genérico, que de todos modos
    // es el significado correcto: tiene referencias, no se puede borrar.
    ['AlgoQueTodaviaNoExiste_fkey (index)', 'CONFLICT'],
  ] as const) {
    assert.throws(
      () => traducirFkDeEspacio(p2003(constraint), 'lab'),
      (error: unknown) => error instanceof ApiError
        && error.status === 409
        && error.code === codigo
        && (error.details as { carrera?: boolean }).carrera === true,
      `${constraint} debe dar ${codigo}`,
    );
  }

  // El mensaje nombra el espacio correcto.
  assert.throws(
    () => traducirFkDeEspacio(p2003('RespuestaRequerimientos_tenantId_aulaId_fkey (index)'), 'classroom'),
    (error: unknown) => error instanceof ApiError && /^El aula/.test(error.message),
  );

  // Cualquier otro error pasa intacto: traducir de más esconderia bugs reales.
  const otro = new Error('algo distinto');
  assert.throws(() => traducirFkDeEspacio(otro, 'lab'), (error: unknown) => error === otro);
});

test('espacios: una campana borrada libera el espacio, y el historial de otra institucion no cuenta', async () => {
  const suffix = `${Date.now()}-${process.pid}-tenancy`;
  const propio = await seedTenant('own', suffix);
  const ajeno = await seedTenant('other', suffix);
  try {
    const admin = await createAdmin(propio.tenant.id, suffix);

    // El laboratorio de otra institucion tiene historial; el propio no. La
    // guarda cuenta siempre con el tenantId, asi que no se contamina.
    await conRespuestaDeRequerimientos(ajeno.tenant.id, { laboratorioId: ajeno.laboratorio.id });

    const borrado = await borrarLaboratorio(
      deleteRequest(`http://localhost/api/laboratorios/${propio.laboratorio.id}`, admin.token),
      { params: { id: String(propio.laboratorio.id) } },
    );
    assert.equal(borrado.status, 204, 'el historial de otra institucion no puede bloquear este borrado');

    // Y el laboratorio ajeno sigue bloqueado para su propio admin.
    const adminAjeno = await createAdmin(ajeno.tenant.id, `${suffix}-ajeno`);
    const bloqueado = await borrarLaboratorio(
      deleteRequest(`http://localhost/api/laboratorios/${ajeno.laboratorio.id}`, adminAjeno.token),
      { params: { id: String(ajeno.laboratorio.id) } },
    );
    assert.equal(bloqueado.status, 409);

    // Al soltar la respuesta (borrando la campana, que cascadea), el espacio
    // vuelve a ser borrable: la guarda refleja el estado real, no un flag.
    await prisma.campanaRequerimientos.deleteMany({ where: { tenantId: ajeno.tenant.id } });
    const liberado = await borrarLaboratorio(
      deleteRequest(`http://localhost/api/laboratorios/${ajeno.laboratorio.id}`, adminAjeno.token),
      { params: { id: String(ajeno.laboratorio.id) } },
    );
    assert.equal(liberado.status, 204);
  } finally {
    await cleanupTenant(propio.tenant.id);
    await cleanupTenant(ajeno.tenant.id);
  }
});
