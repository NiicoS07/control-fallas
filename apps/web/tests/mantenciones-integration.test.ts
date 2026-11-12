import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { config as loadEnv } from 'dotenv';

const testDir = path.dirname(fileURLToPath(import.meta.url));
loadEnv({ path: path.resolve(testDir, '../.env.local') });
loadEnv({ path: path.resolve(testDir, '../.env') });

import { ClaseMantencion, RolUsuario, TenantStatus, UserAccountState } from '@prisma/client';
import { NextRequest } from 'next/server';
import { issueAccessSession } from '../src/lib/auth/session';
import { prisma } from '../src/lib/prisma';
import { GET as listMaintenance, POST as createMaintenance } from '../src/app/api/mantenciones/route';
import { DELETE as deleteMaintenance, GET as getMaintenanceDetail, PUT as updateMaintenance } from '../src/app/api/mantenciones/[id]/route';
import { GET as getSummary } from '../src/app/api/mantenciones/resumen/route';
import {
  GET as listCategories,
  POST as createCategory,
} from '../src/app/api/admin/categorias-mantencion/route';

type Actor = { id: string; token: string };

async function createUser(tenantId: string, rol: RolUsuario, suffix: string): Promise<Actor> {
  const user = await prisma.usuario.create({
    data: {
      tenantId,
      email: `mant-${rol.toLowerCase()}-${suffix}@example.test`,
      rol,
      nombre: rol === RolUsuario.ADMIN ? 'Admin' : 'Soporte',
      apellido: 'Mantenciones',
      rut: `mant-${rol}-${suffix}`,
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

function jsonRequest(url: string, method: string, token: string, body?: unknown) {
  return new NextRequest(url, {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      ...(body !== undefined ? { 'content-type': 'application/json', 'idempotency-key': randomUUID() } : {}),
      ...(method !== 'GET' && body === undefined ? { 'idempotency-key': randomUUID() } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

function getRequest(url: string, token: string) {
  return new NextRequest(url, { method: 'GET', headers: { authorization: `Bearer ${token}` } });
}

/** Un tenant completo: categoría, laboratorio y un equipo dentro de ese laboratorio. */
async function seedTenant(label: string, suffix: string) {
  const tenant = await prisma.tenant.create({
    data: { status: TenantStatus.ACTIVE, slug: `mant-${label}-${suffix}`, nombre: `Mant ${label} ${suffix}` },
  });
  const categoria = await prisma.categoriaMantencion.create({
    data: { tenantId: tenant.id, nombre: 'Software faltante' },
  });
  const laboratorio = await prisma.laboratorio.create({
    data: { tenantId: tenant.id, nombre: `Lab ${label}`, numero: '503' },
  });
  const tipo = await prisma.tipoEquipo.create({
    data: { tenantId: tenant.id, nombre: `PC ${label} ${suffix}` },
  });
  const equipo = await prisma.equipo.create({
    data: { tenantId: tenant.id, tipoId: tipo.id, laboratorioId: laboratorio.id },
  });
  return { tenant, categoria, laboratorio, tipo, equipo };
}

async function cleanupTenant(tenantId: string) {
  await prisma.eventDelivery.deleteMany({ where: { tenantId } });
  await prisma.domainEvent.deleteMany({ where: { tenantId } });
  await prisma.auditLog.deleteMany({ where: { tenantId } });
  await prisma.registroMantencion.deleteMany({ where: { tenantId } });
  await prisma.categoriaMantencion.deleteMany({ where: { tenantId } });
  await prisma.equipo.deleteMany({ where: { tenantId } });
  await prisma.tipoEquipo.deleteMany({ where: { tenantId } });
  await prisma.laboratorio.deleteMany({ where: { tenantId } });
  await prisma.usuario.deleteMany({ where: { tenantId } });
  await prisma.tenant.delete({ where: { id: tenantId } });
}

test('maintenance.create: valida el cuerpo y rechaza referencias ajenas al tenant', async () => {
  const suffix = `${Date.now()}-${process.pid}-create`;
  const propio = await seedTenant('own', suffix);
  const ajeno = await seedTenant('other', suffix);
  try {
    const soporte = await createUser(propio.tenant.id, RolUsuario.SOPORTE_TECNICO, suffix);
    const url = 'http://localhost/api/mantenciones';

    const base = {
      laboratorioId: propio.laboratorio.id,
      categoriaId: propio.categoria.id,
      clase: ClaseMantencion.MANTENCION,
      descripcion: 'Instalé el software que faltaba',
    };

    // Falta el laboratorio, que es obligatorio.
    const sinLaboratorio = await createMaintenance(
      jsonRequest(url, 'POST', soporte.token, { ...base, laboratorioId: undefined }),
    );
    assert.equal(sinLaboratorio.status, 400);
    assert.equal((await sinLaboratorio.json()).error.code, 'BAD_REQUEST');

    // Clase fuera del enum.
    const claseInvalida = await createMaintenance(
      jsonRequest(url, 'POST', soporte.token, { ...base, clase: 'LIMPIEZA' }),
    );
    assert.equal(claseInvalida.status, 400);

    // Descripción vacía.
    const sinDescripcion = await createMaintenance(
      jsonRequest(url, 'POST', soporte.token, { ...base, descripcion: '   ' }),
    );
    assert.equal(sinDescripcion.status, 400);

    // Fecha a futuro.
    const futuro = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
    const fechaFutura = await createMaintenance(
      jsonRequest(url, 'POST', soporte.token, { ...base, fechaRealizacion: futuro }),
    );
    assert.equal(fechaFutura.status, 400);

    // Un laboratorio de otro tenant es indistinguible de uno inexistente.
    const laboratorioAjeno = await createMaintenance(
      jsonRequest(url, 'POST', soporte.token, { ...base, laboratorioId: ajeno.laboratorio.id }),
    );
    assert.equal(laboratorioAjeno.status, 404);

    // Idem para la categoría.
    const categoriaAjena = await createMaintenance(
      jsonRequest(url, 'POST', soporte.token, { ...base, categoriaId: ajeno.categoria.id }),
    );
    assert.equal(categoriaAjena.status, 404);

    // El equipo tiene que estar en el laboratorio del registro.
    const equipoDeOtraSala = await createMaintenance(
      jsonRequest(url, 'POST', soporte.token, { ...base, equipoId: ajeno.equipo.id }),
    );
    assert.equal(equipoDeOtraSala.status, 404);

    // Una categoría desactivada no sirve para registrar algo nuevo.
    await prisma.categoriaMantencion.update({
      where: { tenantId_id: { tenantId: propio.tenant.id, id: propio.categoria.id } },
      data: { activo: false },
    });
    const categoriaInactiva = await createMaintenance(jsonRequest(url, 'POST', soporte.token, base));
    assert.equal(categoriaInactiva.status, 409);
    await prisma.categoriaMantencion.update({
      where: { tenantId_id: { tenantId: propio.tenant.id, id: propio.categoria.id } },
      data: { activo: true },
    });

    // El caso feliz: con equipo de la misma sala.
    const creada = await createMaintenance(
      jsonRequest(url, 'POST', soporte.token, { ...base, equipoId: propio.equipo.id }),
    );
    assert.equal(creada.status, 201);
    const cuerpo = await creada.json();
    assert.equal(cuerpo.data.laboratorio.id, propio.laboratorio.id);
    assert.equal(cuerpo.data.equipo.id, propio.equipo.id);
    assert.equal(cuerpo.data.autorId, soporte.id);
    assert.equal(cuerpo.data.autorNombre, 'Soporte Mantenciones');

    // Y queda un evento de dominio en el outbox, como los demás productores.
    const eventos = await prisma.domainEvent.count({
      where: { tenantId: propio.tenant.id, aggregateType: 'MAINTENANCE', type: 'MaintenanceChanged' },
    });
    assert.equal(eventos, 1);

    assert.equal(await prisma.registroMantencion.count({ where: { tenantId: propio.tenant.id } }), 1);

    const segundoEquipo = await prisma.equipo.create({
      data: { tenantId: propio.tenant.id, tipoId: propio.tipo.id, laboratorioId: propio.laboratorio.id },
    });
    const multiple = await createMaintenance(
      jsonRequest(url, 'POST', soporte.token, { ...base, equipoIds: [propio.equipo.id, segundoEquipo.id] }),
    );
    assert.equal(multiple.status, 201);
    const multipleBody = await multiple.json();
    assert.equal(multipleBody.data.cantidad, 2);
    assert.deepEqual(multipleBody.data.registros.map((item: { equipo: { id: number } }) => item.equipo.id), [propio.equipo.id, segundoEquipo.id]);
    assert.equal(await prisma.registroMantencion.count({ where: { tenantId: propio.tenant.id } }), 3);
  } finally {
    await cleanupTenant(propio.tenant.id);
    await cleanupTenant(ajeno.tenant.id);
  }
});

test('maintenance: solo el autor o un admin pueden editar y eliminar', async () => {
  const suffix = `${Date.now()}-${process.pid}-authz`;
  const { tenant, categoria, laboratorio, equipo } = await seedTenant('authz', suffix);
  try {
    const autor = await createUser(tenant.id, RolUsuario.SOPORTE_TECNICO, `${suffix}-autor`);
    const otroSoporte = await prisma.usuario.create({
      data: {
        tenantId: tenant.id, email: `mant-otro-${suffix}@example.test`, rol: RolUsuario.SOPORTE_TECNICO,
        nombre: 'Otro', apellido: 'Soporte', rut: `mant-otro-${suffix}`, telefono: '900000001',
        activo: true, emailVerificado: true, accountState: UserAccountState.ACTIVE,
        authCredential: { create: { passwordHash: 'integration-not-used' } },
      },
    });
    const otroSesion = await issueAccessSession({
      kind: 'USER', id: otroSoporte.id, tenantId: tenant.id, tenantAccessEpoch: 0,
      role: otroSoporte.rol, authEpoch: 0, email: otroSoporte.email,
    });
    const admin = await createUser(tenant.id, RolUsuario.ADMIN, suffix);

    const registro = await prisma.registroMantencion.create({
      data: {
        tenantId: tenant.id, categoriaId: categoria.id, laboratorioId: laboratorio.id,
        clase: ClaseMantencion.REPARACION, descripcion: 'Cambié el cable de red',
        autorId: autor.id, autorNombre: 'Soporte Mantenciones',
      },
    });
    const url = `http://localhost/api/mantenciones/${registro.id}`;
    const detalleAutor = await getMaintenanceDetail(getRequest(url, autor.token), { params: { id: String(registro.id) } });
    assert.equal(detalleAutor.status, 200);
    const detalleAutorData = (await detalleAutor.json()).data;
    assert.equal(detalleAutorData.puedeEditar, true);
    assert.equal(detalleAutorData.autorRol, RolUsuario.SOPORTE_TECNICO);
    assert.deepEqual(detalleAutorData.equiposResaltados, [equipo.id]);

    const detalleOtroSoporte = await getMaintenanceDetail(getRequest(url, otroSesion.accessToken), { params: { id: String(registro.id) } });
    assert.equal(detalleOtroSoporte.status, 200);
    assert.equal((await detalleOtroSoporte.json()).data.puedeEditar, false);

    const detalleAdmin = await getMaintenanceDetail(getRequest(url, admin.token), { params: { id: String(registro.id) } });
    assert.equal((await detalleAdmin.json()).data.puedeEditar, true);

    const edicion = {
      laboratorioId: laboratorio.id,
      categoriaId: categoria.id,
      clase: ClaseMantencion.MEJORA,
      descripcion: 'Descripción corregida',
    };

    // Otro técnico de soporte, que no es el autor: 403.
    const ajeno = await updateMaintenance(
      jsonRequest(url, 'PUT', otroSesion.accessToken, edicion),
      { params: { id: String(registro.id) } },
    );
    assert.equal(ajeno.status, 403);
    assert.equal((await ajeno.json()).error.code, 'FORBIDDEN');

    const borradoAjeno = await deleteMaintenance(
      jsonRequest(url, 'DELETE', otroSesion.accessToken),
      { params: { id: String(registro.id) } },
    );
    assert.equal(borradoAjeno.status, 403);

    // El autor sí puede.
    const porAutor = await updateMaintenance(
      jsonRequest(url, 'PUT', autor.token, edicion),
      { params: { id: String(registro.id) } },
    );
    assert.equal(porAutor.status, 200);
    assert.equal((await porAutor.json()).data.clase, ClaseMantencion.MEJORA);

    // Y un admin, aunque no sea el autor.
    const porAdmin = await updateMaintenance(
      jsonRequest(url, 'PUT', admin.token, { ...edicion, descripcion: 'Corregido por el admin' }),
      { params: { id: String(registro.id) } },
    );
    assert.equal(porAdmin.status, 200);

    // El borrado deja rastro en AuditLog con la entidad y su id.
    const borrado = await deleteMaintenance(
      jsonRequest(url, 'DELETE', admin.token),
      { params: { id: String(registro.id) } },
    );
    assert.equal(borrado.status, 204);
    assert.equal(await prisma.registroMantencion.count({ where: { tenantId: tenant.id } }), 0);
    const auditoria = await prisma.auditLog.findFirst({
      where: { tenantId: tenant.id, entidad: 'RegistroMantencion', entidadId: String(registro.id), accion: 'ELIMINAR' },
    });
    assert.ok(auditoria, 'el borrado debe quedar auditado con entidad e id');
    assert.equal(auditoria.usuarioId, admin.id);
  } finally {
    await cleanupTenant(tenant.id);
  }
});

test('maintenance.update: sin fechaRealizacion conserva el instante del trabajo', async () => {
  const suffix = `${Date.now()}-${process.pid}-fecha`;
  const { tenant, categoria, laboratorio } = await seedTenant('fecha', suffix);
  try {
    const soporte = await createUser(tenant.id, RolUsuario.SOPORTE_TECNICO, suffix);

    // Una mantención anotada hace una hora: el instante exacto es el dato.
    const haceUnaHora = new Date(Date.now() - 60 * 60 * 1000);
    const registro = await prisma.registroMantencion.create({
      data: {
        tenantId: tenant.id, categoriaId: categoria.id, laboratorioId: laboratorio.id,
        clase: ClaseMantencion.MANTENCION, descripcion: 'Instalé el software',
        fechaRealizacion: haceUnaHora,
        autorId: soporte.id, autorNombre: 'Soporte Mantenciones',
      },
    });
    const url = `http://localhost/api/mantenciones/${registro.id}`;
    const base = {
      laboratorioId: laboratorio.id,
      categoriaId: categoria.id,
      clase: ClaseMantencion.MANTENCION,
    };

    // Corregir un typo sin tocar la fecha no puede mover el registro: así manda
    // el diálogo cuando el día no cambió.
    const soloDescripcion = await updateMaintenance(
      jsonRequest(url, 'PUT', soporte.token, { ...base, descripcion: 'Instalé el software que faltaba' }),
      { params: { id: String(registro.id) } },
    );
    assert.equal(soloDescripcion.status, 200);
    const tras = await prisma.registroMantencion.findUniqueOrThrow({
      where: { tenantId_id: { tenantId: tenant.id, id: registro.id } },
    });
    assert.equal(
      tras.fechaRealizacion.getTime(),
      haceUnaHora.getTime(),
      'editar la descripcion no puede reescribir la hora del trabajo',
    );
    assert.equal(tras.descripcion, 'Instalé el software que faltaba');

    // Cuando el día elegido es hoy, el diálogo manda el instante actual, que
    // nunca cae en el futuro — con mediodía fijo esto daba 400 antes de las 12.
    const ahora = new Date();
    const conHoy = await updateMaintenance(
      jsonRequest(url, 'PUT', soporte.token, {
        ...base, descripcion: 'Con la hora de ahora', fechaRealizacion: ahora.toISOString(),
      }),
      { params: { id: String(registro.id) } },
    );
    assert.equal(conHoy.status, 200, 'la hora actual no puede considerarse futura');
    const trasHoy = await prisma.registroMantencion.findUniqueOrThrow({
      where: { tenantId_id: { tenantId: tenant.id, id: registro.id } },
    });
    assert.equal(trasHoy.fechaRealizacion.getTime(), ahora.getTime());

    // Mediodía de un día pasado también sirve (es lo que manda para otro día).
    const ayerMediodia = new Date(Date.now() - 24 * 60 * 60 * 1000);
    ayerMediodia.setHours(12, 0, 0, 0);
    const conAyer = await updateMaintenance(
      jsonRequest(url, 'PUT', soporte.token, {
        ...base, descripcion: 'Fue ayer', fechaRealizacion: ayerMediodia.toISOString(),
      }),
      { params: { id: String(registro.id) } },
    );
    assert.equal(conAyer.status, 200);

    // Y el mediodía de hoy sigue rechazándose si todavía es la mañana, que es
    // justo por lo que el diálogo dejó de mandarlo.
    const mediodiaHoy = new Date();
    mediodiaHoy.setHours(12, 0, 0, 0);
    if (mediodiaHoy.getTime() > Date.now() + 60_000) {
      const conMediodia = await updateMaintenance(
        jsonRequest(url, 'PUT', soporte.token, {
          ...base, descripcion: 'Mediodia fijo', fechaRealizacion: mediodiaHoy.toISOString(),
        }),
        { params: { id: String(registro.id) } },
      );
      assert.equal(conMediodia.status, 400, 'una fecha a futuro sigue siendo 400');
    }
  } finally {
    await cleanupTenant(tenant.id);
  }
});

test('maintenance: la lista, los agregados y el catálogo solo ven el propio tenant', async () => {
  const suffix = `${Date.now()}-${process.pid}-tenancy`;
  const propio = await seedTenant('list-own', suffix);
  const ajeno = await seedTenant('list-other', suffix);
  try {
    const soporte = await createUser(propio.tenant.id, RolUsuario.SOPORTE_TECNICO, suffix);
    const admin = await createUser(propio.tenant.id, RolUsuario.ADMIN, suffix);

    await prisma.registroMantencion.createMany({
      data: [
        {
          tenantId: propio.tenant.id, categoriaId: propio.categoria.id, laboratorioId: propio.laboratorio.id,
          clase: ClaseMantencion.MANTENCION, descripcion: 'Propia 1',
          autorId: soporte.id, autorNombre: 'Soporte Mantenciones',
        },
        {
          tenantId: propio.tenant.id, categoriaId: propio.categoria.id, laboratorioId: propio.laboratorio.id,
          clase: ClaseMantencion.MEJORA, descripcion: 'Propia 2',
          autorId: soporte.id, autorNombre: 'Soporte Mantenciones',
        },
        {
          tenantId: ajeno.tenant.id, categoriaId: ajeno.categoria.id, laboratorioId: ajeno.laboratorio.id,
          clase: ClaseMantencion.MANTENCION, descripcion: 'De otra institución',
          autorId: soporte.id, autorNombre: 'Soporte de otra institución',
        },
      ],
    });

    const registroAjeno = await prisma.registroMantencion.findFirstOrThrow({
      where: { tenantId: ajeno.tenant.id, descripcion: 'De otra institución' },
      select: { id: true },
    });
    const detalleAjeno = await getMaintenanceDetail(
      getRequest(`http://localhost/api/mantenciones/${registroAjeno.id}`, soporte.token),
      { params: { id: String(registroAjeno.id) } },
    );
    assert.equal(detalleAjeno.status, 404, 'el detalle de otro tenant debe parecer inexistente');

    const lista = await listMaintenance(getRequest('http://localhost/api/mantenciones', soporte.token));
    assert.equal(lista.status, 200);
    const cuerpoLista = (await lista.json()).data;
    assert.equal(cuerpoLista.total, 2, 'un registro de otro tenant no puede aparecer');
    assert.ok(cuerpoLista.registros.every((row: { descripcion: string }) => row.descripcion !== 'De otra institución'));

    const resumen = await getSummary(getRequest('http://localhost/api/mantenciones/resumen', soporte.token));
    assert.equal(resumen.status, 200);
    const cuerpoResumen = (await resumen.json()).data;
    assert.equal(cuerpoResumen.total, 2, 'un registro de otro tenant no puede contarse');
    assert.equal(cuerpoResumen.porLaboratorio.length, 1);
    assert.equal(cuerpoResumen.porLaboratorio[0].laboratorioId, propio.laboratorio.id);
    assert.equal(
      cuerpoResumen.porClase.find((row: { clase: string }) => row.clase === 'MANTENCION').cantidad,
      1,
    );

    // El filtro por clase recorta la lista y los agregados por igual.
    const soloMejoras = await listMaintenance(
      getRequest('http://localhost/api/mantenciones?clase=MEJORA', soporte.token),
    );
    assert.equal((await soloMejoras.json()).data.total, 1);

    // El catálogo es solo de admin.
    const catalogoPorSoporte = await listCategories(
      getRequest('http://localhost/api/admin/categorias-mantencion', soporte.token),
    );
    assert.equal(catalogoPorSoporte.status, 403);

    const catalogoPorAdmin = await listCategories(
      getRequest('http://localhost/api/admin/categorias-mantencion', admin.token),
    );
    assert.equal(catalogoPorAdmin.status, 200);
    const categorias = (await catalogoPorAdmin.json()).data;
    assert.equal(categorias.length, 1);
    assert.equal(categorias[0].id, propio.categoria.id);

    // Y rechaza un nombre repetido dentro del tenant.
    const repetida = await createCategory(
      jsonRequest('http://localhost/api/admin/categorias-mantencion', 'POST', admin.token, {
        nombre: 'Software faltante',
      }),
    );
    assert.equal(repetida.status, 409);
    assert.equal((await repetida.json()).error.code, 'CONFLICT');

    // El mismo nombre en otro tenant no choca: la unique es (tenantId, nombre).
    const otraInstitucion = await createUser(ajeno.tenant.id, RolUsuario.ADMIN, `${suffix}-otro`);
    const mismaEnOtroTenant = await createCategory(
      jsonRequest('http://localhost/api/admin/categorias-mantencion', 'POST', otraInstitucion.token, {
        nombre: 'Drivers desactualizados',
      }),
    );
    assert.equal(mismaEnOtroTenant.status, 201);
  } finally {
    await cleanupTenant(propio.tenant.id);
    await cleanupTenant(ajeno.tenant.id);
  }
});

test('maintenance: un rango que termina hoy trae la mantención de hoy', async () => {
  const suffix = `${Date.now()}-${process.pid}-rango`;
  const { tenant, categoria, laboratorio } = await seedTenant('rango', suffix);
  try {
    const soporte = await createUser(tenant.id, RolUsuario.SOPORTE_TECNICO, suffix);

    // El flujo principal: soporte registra algo y abre el panel, que arranca
    // con `fechaFin = hoy`. Antes el rango se corría un día y no aparecía nada.
    const creada = await createMaintenance(
      jsonRequest('http://localhost/api/mantenciones', 'POST', soporte.token, {
        laboratorioId: laboratorio.id,
        categoriaId: categoria.id,
        clase: ClaseMantencion.MANTENCION,
        descripcion: 'Registrada recién, tiene que aparecer hoy',
      }),
    );
    assert.equal(creada.status, 201);

    const hoy = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Santiago',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
    const query = `fechaInicio=${hoy}&fechaFin=${hoy}`;

    const lista = await listMaintenance(
      getRequest(`http://localhost/api/mantenciones?${query}`, soporte.token),
    );
    assert.equal(lista.status, 200);
    assert.equal((await lista.json()).data.total, 1, 'el rango que termina hoy debe incluir lo de hoy');

    const resumen = await getSummary(
      getRequest(`http://localhost/api/mantenciones/resumen?${query}`, soporte.token),
    );
    assert.equal(resumen.status, 200);
    const datos = (await resumen.json()).data;
    assert.equal(datos.total, 1, 'los agregados tambien deben contarla');
    assert.equal(datos.porMes.length, 1);
    assert.equal(datos.porLaboratorio[0].cantidad, 1);

    // Un rango que termina ayer no la trae.
    const ayer = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Santiago',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date(Date.now() - 24 * 60 * 60 * 1000));
    const anterior = await listMaintenance(
      getRequest(`http://localhost/api/mantenciones?fechaFin=${ayer}`, soporte.token),
    );
    assert.equal((await anterior.json()).data.total, 0);
  } finally {
    await cleanupTenant(tenant.id);
  }
});

test('maintenance: el resumen por mes en SQL da la misma salida que el agrupado en memoria', async () => {
  const suffix = `${Date.now()}-${process.pid}-resumen-mes`;
  const { tenant, categoria, laboratorio } = await seedTenant('resumen-mes', suffix);
  try {
    const soporte = await createUser(tenant.id, RolUsuario.SOPORTE_TECNICO, suffix);

    // Instantes UTC elegidos a mano. El segundo son las 22:00 chilenas del 31
    // de enero, que en UTC ya es 1 de febrero: el caso que `getMonth()` sobre
    // un proceso en UTC agrupaba mal, y que `date_trunc(... AT TIME ZONE
    // 'America/Santiago')` y el viejo agrupado en memoria tienen que resolver
    // igual, al mes de Chile (enero).
    const instantes = [
      new Date('2026-01-01T15:00:00.000Z'),
      new Date('2026-02-01T01:00:00.000Z'),
      new Date('2026-01-31T23:30:00.000Z'),
      new Date('2026-03-15T12:00:00.000Z'),
      new Date('2026-03-15T18:00:00.000Z'),
    ];
    await prisma.registroMantencion.createMany({
      data: instantes.map((fechaRealizacion, i) => ({
        tenantId: tenant.id, categoriaId: categoria.id, laboratorioId: laboratorio.id,
        clase: ClaseMantencion.MANTENCION, descripcion: `Instante ${i}`,
        autorId: soporte.id, autorNombre: 'Soporte Mantenciones',
        fechaRealizacion,
      })),
    });

    // La vieja implementación (ya borrada de `maintenance-command.ts` y de la
    // ruta): agrupar en memoria el mes chileno de cada fila, con la misma
    // etiqueta que armaba `route.ts` antes de este ticket.
    const mesChilenoViejo = (instante: Date) =>
      new Intl.DateTimeFormat('en-CA', {
        timeZone: 'America/Santiago', year: 'numeric', month: '2-digit', day: '2-digit',
      }).format(instante).slice(0, 7);
    const etiquetaMesVieja = (clave: string) => {
      const [anio, mes] = clave.split('-').map(Number);
      return new Date(anio, mes - 1, 1).toLocaleDateString('es-CL', { month: 'short', year: 'numeric' });
    };
    const filas = await prisma.registroMantencion.findMany({
      where: { tenantId: tenant.id }, select: { fechaRealizacion: true },
    });
    const porMesViejoMapa = new Map<string, number>();
    for (const { fechaRealizacion } of filas) {
      const clave = mesChilenoViejo(fechaRealizacion);
      porMesViejoMapa.set(clave, (porMesViejoMapa.get(clave) ?? 0) + 1);
    }
    const porMesViejo = [...porMesViejoMapa.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([clave, cantidad]) => ({ clave, mes: etiquetaMesVieja(clave), cantidad }));

    const resumen = await getSummary(getRequest('http://localhost/api/mantenciones/resumen', soporte.token));
    assert.equal(resumen.status, 200);
    const datos = (await resumen.json()).data;

    assert.deepEqual(datos.porMes, porMesViejo);
    assert.deepEqual(datos.porMes, [
      { clave: '2026-01', mes: 'ene 2026', cantidad: 3 },
      { clave: '2026-03', mes: 'mar 2026', cantidad: 2 },
    ]);
  } finally {
    await cleanupTenant(tenant.id);
  }
});

test('maintenance: una credencial docente no puede registrar ni listar mantenciones', async () => {
  const suffix = `${Date.now()}-${process.pid}-credential`;
  const { tenant, categoria, laboratorio } = await seedTenant('credential', suffix);
  try {
    const credencial = await prisma.credencialDocente.create({
      data: { tenantId: tenant.id, username: `docente-${suffix}`, passwordHash: 'integration-not-used' },
    });
    const sesion = await issueAccessSession({
      kind: 'DESKTOP_CREDENTIAL', id: credencial.id, tenantId: tenant.id, tenantAccessEpoch: 0,
      role: 'DESKTOP_CREDENTIAL', authEpoch: 0, username: credencial.username,
    });

    const creada = await createMaintenance(
      jsonRequest('http://localhost/api/mantenciones', 'POST', sesion.accessToken, {
        laboratorioId: laboratorio.id,
        categoriaId: categoria.id,
        clase: ClaseMantencion.MANTENCION,
        descripcion: 'No debería poder',
      }),
    );
    assert.equal(creada.status, 403);

    const lista = await listMaintenance(getRequest('http://localhost/api/mantenciones', sesion.accessToken));
    assert.equal(lista.status, 403);

    const detalle = await getMaintenanceDetail(
      getRequest('http://localhost/api/mantenciones/1', sesion.accessToken),
      { params: { id: '1' } },
    );
    assert.equal(detalle.status, 403);

    assert.equal(await prisma.registroMantencion.count({ where: { tenantId: tenant.id } }), 0);
  } finally {
    await prisma.credencialDocente.deleteMany({ where: { tenantId: tenant.id } });
    await cleanupTenant(tenant.id);
  }
});
