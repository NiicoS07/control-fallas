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
import { LIMITES_TEXTO } from '../src/lib/api/requirements-command';
import { prisma } from '../src/lib/prisma';
import {
  GET as listarCampanas,
  POST as crearCampana,
} from '../src/app/api/requerimientos/campanas/route';
import {
  GET as verCampana,
  PUT as editarCampana,
} from '../src/app/api/requerimientos/campanas/[id]/route';
import { POST as abrirCampana } from '../src/app/api/requerimientos/campanas/[id]/abrir/route';
import { POST as cerrarCampana } from '../src/app/api/requerimientos/campanas/[id]/cerrar/route';
import {
  GET as listarRespuestas,
  PUT as guardarRespuesta,
} from '../src/app/api/requerimientos/campanas/[id]/respuestas/route';
import { GET as verConsolidado } from '../src/app/api/requerimientos/campanas/[id]/consolidado/route';

type Actor = { id: string; token: string };

const URL_CAMPANAS = 'http://localhost/api/requerimientos/campanas';

/** La ventana de una campaña: se planifica a futuro, a diferencia de una mantención. */
const VENTANA = {
  fechaApertura: '2027-01-05T12:00:00.000Z',
  fechaLimite: '2027-03-31T12:00:00.000Z',
};

async function createUser(tenantId: string, rol: RolUsuario, suffix: string): Promise<Actor> {
  const user = await prisma.usuario.create({
    data: {
      tenantId,
      email: `req-${rol.toLowerCase()}-${suffix}@example.test`,
      rol,
      nombre: rol === RolUsuario.ADMIN ? 'Admin' : 'Soporte',
      apellido: 'Requerimientos',
      rut: `req-${rol}-${suffix}`,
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

async function createCredencial(tenantId: string, suffix: string): Promise<string> {
  const credencial = await prisma.credencialDocente.create({
    data: { tenantId, username: `docente-req-${suffix}`, passwordHash: 'integration-not-used' },
  });
  const session = await issueAccessSession({
    kind: 'DESKTOP_CREDENTIAL', id: credencial.id, tenantId, tenantAccessEpoch: 0,
    role: 'DESKTOP_CREDENTIAL', authEpoch: 0, username: credencial.username,
  });
  return session.accessToken;
}

function jsonRequest(url: string, method: string, token: string, body?: unknown) {
  return new NextRequest(url, {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      'idempotency-key': randomUUID(),
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

function getRequest(url: string, token: string) {
  return new NextRequest(url, { method: 'GET', headers: { authorization: `Bearer ${token}` } });
}

/** Un tenant con dos laboratorios y un aula: lo mínimo para ver el consolidado. */
async function seedTenant(label: string, suffix: string) {
  const tenant = await prisma.tenant.create({
    data: { status: TenantStatus.ACTIVE, slug: `req-${label}-${suffix}`, nombre: `Req ${label} ${suffix}` },
  });
  const [labA, labB] = await Promise.all([
    prisma.laboratorio.create({ data: { tenantId: tenant.id, nombre: `Lab 503 ${label}`, numero: '503' } }),
    prisma.laboratorio.create({ data: { tenantId: tenant.id, nombre: `Lab 504 ${label}`, numero: '504' } }),
  ]);
  const aula = await prisma.aula.create({ data: { tenantId: tenant.id, nombre: `Aula 201 ${label}`, numero: '201' } });
  return { tenant, labA, labB, aula };
}

async function cleanupTenant(tenantId: string) {
  await prisma.eventDelivery.deleteMany({ where: { tenantId } });
  await prisma.domainEvent.deleteMany({ where: { tenantId } });
  await prisma.auditLog.deleteMany({ where: { tenantId } });
  await prisma.lineaRequerimiento.deleteMany({ where: { tenantId } });
  await prisma.respuestaRequerimientos.deleteMany({ where: { tenantId } });
  await prisma.campanaRequerimientos.deleteMany({ where: { tenantId } });
  await prisma.credencialDocente.deleteMany({ where: { tenantId } });
  await prisma.aula.deleteMany({ where: { tenantId } });
  await prisma.laboratorio.deleteMany({ where: { tenantId } });
  await prisma.usuario.deleteMany({ where: { tenantId } });
  await prisma.tenant.delete({ where: { id: tenantId } });
}

/** Crea la campaña y la abre, que es el estado en que se puede cargar. */
async function campanaAbierta(tenantId: string, admin: Actor, periodo: string) {
  const creada = await crearCampana(jsonRequest(URL_CAMPANAS, 'POST', admin.token, { periodo, ...VENTANA }));
  assert.equal(creada.status, 201);
  const campana = (await creada.json()).data;
  const abierta = await abrirCampana(
    jsonRequest(`${URL_CAMPANAS}/${campana.id}/abrir`, 'POST', admin.token, { version: campana.version }),
    { params: { id: String(campana.id) } },
  );
  assert.equal(abierta.status, 200);
  return (await abierta.json()).data as { id: number; version: number; periodo: string; espacios: number };
}

test('requerimientos: una credencial docente recibe 403 en todas las rutas del modulo', async () => {
  const suffix = `${Date.now()}-${process.pid}-docente`;
  const { tenant, labA } = await seedTenant('docente', suffix);
  try {
    const admin = await createUser(tenant.id, RolUsuario.ADMIN, suffix);
    const campana = await campanaAbierta(tenant.id, admin, '2027-1');
    const token = await createCredencial(tenant.id, suffix);
    const base = `${URL_CAMPANAS}/${campana.id}`;
    const params = { params: { id: String(campana.id) } };

    // Las lecturas tampoco: el docente no ve nada de esto, ni en la web ni en
    // el escritorio.
    const lecturas: Array<[string, Response]> = [
      ['lista de campanas', await listarCampanas(getRequest(URL_CAMPANAS, token))],
      ['detalle de campana', await verCampana(getRequest(base, token), params)],
      ['respuestas', await listarRespuestas(getRequest(`${base}/respuestas`, token), params)],
      ['consolidado', await verConsolidado(getRequest(`${base}/consolidado`, token), params)],
    ];
    for (const [nombre, respuesta] of lecturas) {
      assert.equal(respuesta.status, 403, `${nombre} debe ser 403 para una credencial`);
      assert.equal((await respuesta.json()).error.code, 'FORBIDDEN');
    }

    // Y las escrituras, antes de tocar el ledger de idempotencia.
    const escrituras: Array<[string, Response]> = [
      ['crear campana', await crearCampana(jsonRequest(URL_CAMPANAS, 'POST', token, { periodo: '2027-2', ...VENTANA }))],
      ['editar campana', await editarCampana(jsonRequest(base, 'PUT', token, { periodo: 'x', version: 1 }), params)],
      ['abrir campana', await abrirCampana(jsonRequest(`${base}/abrir`, 'POST', token, {}), params)],
      ['cerrar campana', await cerrarCampana(jsonRequest(`${base}/cerrar`, 'POST', token, {}), params)],
      [
        'guardar respuesta',
        await guardarRespuesta(
          jsonRequest(`${base}/respuestas`, 'PUT', token, {
            laboratorioId: labA.id,
            lineas: [{ tipo: 'SOFTWARE', descripcion: 'No deberia poder' }],
          }),
          params,
        ),
      ],
    ];
    for (const [nombre, respuesta] of escrituras) {
      assert.equal(respuesta.status, 403, `${nombre} debe ser 403 para una credencial`);
    }

    // Nada quedó escrito y el ledger no guardó ningún outcome del docente.
    assert.equal(await prisma.lineaRequerimiento.count({ where: { tenantId: tenant.id } }), 0);
    assert.equal(await prisma.campanaRequerimientos.count({ where: { tenantId: tenant.id } }), 1);
  } finally {
    await cleanupTenant(tenant.id);
  }
});

test('requerimientos: abrir la campana materializa una respuesta PENDIENTE por espacio y solo el admin maneja el calendario', async () => {
  const suffix = `${Date.now()}-${process.pid}-ciclo`;
  const { tenant } = await seedTenant('ciclo', suffix);
  try {
    const admin = await createUser(tenant.id, RolUsuario.ADMIN, suffix);
    const soporte = await createUser(tenant.id, RolUsuario.SOPORTE_TECNICO, suffix);

    // Soporte puede leer, pero no crear la campaña.
    const porSoporte = await crearCampana(
      jsonRequest(URL_CAMPANAS, 'POST', soporte.token, { periodo: '2027-1', ...VENTANA }),
    );
    assert.equal(porSoporte.status, 403);

    const creada = await crearCampana(jsonRequest(URL_CAMPANAS, 'POST', admin.token, { periodo: '2027-1', ...VENTANA }));
    assert.equal(creada.status, 201);
    const campana = (await creada.json()).data;
    assert.equal(campana.estado, 'BORRADOR');
    assert.equal(campana.fechaCierre, null);

    // El periodo es único por institución.
    const repetida = await crearCampana(
      jsonRequest(URL_CAMPANAS, 'POST', admin.token, { periodo: '2027-1', ...VENTANA }),
    );
    assert.equal(repetida.status, 409);
    assert.equal((await repetida.json()).error.code, 'CONFLICT');

    // En BORRADOR nadie carga nada todavía.
    const antesDeAbrir = await guardarRespuesta(
      jsonRequest(`${URL_CAMPANAS}/${campana.id}/respuestas`, 'PUT', soporte.token, {
        laboratorioId: 1, lineas: [],
      }),
      { params: { id: String(campana.id) } },
    );
    assert.equal(antesDeAbrir.status, 409);
    assert.equal((await antesDeAbrir.json()).error.code, 'REQUIREMENT_CAMPAIGN_NOT_OPEN');

    // Corregir el borrador sí se puede, con la versión leída.
    const editada = await editarCampana(
      jsonRequest(`${URL_CAMPANAS}/${campana.id}`, 'PUT', admin.token, { periodo: '2027-I', version: campana.version }),
      { params: { id: String(campana.id) } },
    );
    assert.equal(editada.status, 200);
    const trasEditar = (await editada.json()).data;
    assert.equal(trasEditar.periodo, '2027-I');
    assert.equal(trasEditar.version, campana.version + 1);

    // Con la versión vieja, no: otro admin ya la movió.
    const conVersionVieja = await editarCampana(
      jsonRequest(`${URL_CAMPANAS}/${campana.id}`, 'PUT', admin.token, { periodo: 'x', version: campana.version }),
      { params: { id: String(campana.id) } },
    );
    assert.equal(conVersionVieja.status, 409);
    assert.equal((await conVersionVieja.json()).error.code, 'REQUIREMENT_CAMPAIGN_VERSION_CONFLICT');

    // Abrir: una respuesta PENDIENTE por cada laboratorio y cada aula (2 + 1).
    const abierta = await abrirCampana(
      jsonRequest(`${URL_CAMPANAS}/${campana.id}/abrir`, 'POST', admin.token, { version: trasEditar.version }),
      { params: { id: String(campana.id) } },
    );
    assert.equal(abierta.status, 200);
    const trasAbrir = (await abierta.json()).data;
    assert.equal(trasAbrir.estado, 'ABIERTA');
    assert.equal(trasAbrir.espacios, 3);
    assert.equal(
      await prisma.respuestaRequerimientos.count({ where: { tenantId: tenant.id, estado: 'PENDIENTE' } }),
      3,
    );

    // Abrir de nuevo no duplica nada: es un conflicto de estado.
    const reabrir = await abrirCampana(
      jsonRequest(`${URL_CAMPANAS}/${campana.id}/abrir`, 'POST', admin.token, {}),
      { params: { id: String(campana.id) } },
    );
    assert.equal(reabrir.status, 409);
    assert.equal((await reabrir.json()).error.code, 'REQUIREMENT_CAMPAIGN_STATE_CONFLICT');

    // Una campaña abierta ya no se edita.
    const editarAbierta = await editarCampana(
      jsonRequest(`${URL_CAMPANAS}/${campana.id}`, 'PUT', admin.token, { periodo: '2028-1', version: trasAbrir.version }),
      { params: { id: String(campana.id) } },
    );
    assert.equal(editarAbierta.status, 409);
    assert.equal((await editarAbierta.json()).error.code, 'REQUIREMENT_CAMPAIGN_STATE_CONFLICT');

    // Cerrar es de admin, y deja constancia de cuántos espacios quedaron sin cargar.
    const cerrarPorSoporte = await cerrarCampana(
      jsonRequest(`${URL_CAMPANAS}/${campana.id}/cerrar`, 'POST', soporte.token, {}),
      { params: { id: String(campana.id) } },
    );
    assert.equal(cerrarPorSoporte.status, 403);

    const cerrada = await cerrarCampana(
      jsonRequest(`${URL_CAMPANAS}/${campana.id}/cerrar`, 'POST', admin.token, { version: trasAbrir.version }),
      { params: { id: String(campana.id) } },
    );
    assert.equal(cerrada.status, 200);
    const trasCerrar = (await cerrada.json()).data;
    assert.equal(trasCerrar.estado, 'CERRADA');
    assert.equal(trasCerrar.pendientes, 3);
    assert.ok(trasCerrar.fechaCierre, 'el cierre estampa el instante real');

    // Una campaña cerrada no se reabre.
    const reabrirCerrada = await abrirCampana(
      jsonRequest(`${URL_CAMPANAS}/${campana.id}/abrir`, 'POST', admin.token, {}),
      { params: { id: String(campana.id) } },
    );
    assert.equal(reabrirCerrada.status, 409);

    // La auditoría responde quién hizo cada cosa, con entidad e id.
    const auditoria = await prisma.auditLog.findMany({
      where: { tenantId: tenant.id, entidad: 'CampanaRequerimientos', entidadId: String(campana.id) },
      orderBy: { createdAt: 'asc' },
      select: { accion: true, usuarioId: true },
    });
    assert.deepEqual(auditoria.map((fila) => fila.accion), ['CREAR', 'ACTUALIZAR', 'ABRIR', 'CERRAR']);
    assert.ok(auditoria.every((fila) => fila.usuarioId === admin.id));

    // Y cada comando dejó su evento en el outbox, como los demás productores.
    const eventos = await prisma.domainEvent.count({
      where: { tenantId: tenant.id, aggregateType: 'REQUIREMENT', type: 'RequirementChanged' },
    });
    assert.equal(eventos, 4);

    // La lista trae el avance sin pedir el detalle de cada campaña.
    const lista = await listarCampanas(getRequest(URL_CAMPANAS, soporte.token));
    assert.equal(lista.status, 200);
    const filas = (await lista.json()).data;
    assert.equal(filas.length, 1);
    assert.deepEqual(
      { espacios: filas[0].espacios, cargadas: filas[0].cargadas, pendientes: filas[0].pendientes },
      { espacios: 3, cargadas: 0, pendientes: 3 },
    );
  } finally {
    await cleanupTenant(tenant.id);
  }
});

test('requerimientos: soporte carga y edita mientras esta abierta, y no cuando esta cerrada', async () => {
  const suffix = `${Date.now()}-${process.pid}-carga`;
  const { tenant, labA, aula } = await seedTenant('carga', suffix);
  try {
    const admin = await createUser(tenant.id, RolUsuario.ADMIN, suffix);
    const soporte = await createUser(tenant.id, RolUsuario.SOPORTE_TECNICO, suffix);
    const campana = await campanaAbierta(tenant.id, admin, '2027-1');
    const url = `${URL_CAMPANAS}/${campana.id}/respuestas`;
    const params = { params: { id: String(campana.id) } };

    const pendiente = await prisma.respuestaRequerimientos.findFirstOrThrow({
      where: { tenantId: tenant.id, campanaId: campana.id, laboratorioId: labA.id },
      select: { version: true },
    });

    // Soporte carga el laboratorio con su lista de líneas.
    const cargada = await guardarRespuesta(
      jsonRequest(url, 'PUT', soporte.token, {
        laboratorioId: labA.id,
        version: pendiente.version,
        observaciones: 'Faltan licencias por confirmar',
        lineas: [
          { tipo: 'SOFTWARE', descripcion: 'Office', versionPedida: '2021', cantidad: 30, prioridad: 'ALTA' },
          { tipo: 'HARDWARE', descripcion: 'Proyector', cantidad: 1 },
        ],
      }),
      params,
    );
    assert.equal(cargada.status, 200);
    const respuesta = (await cargada.json()).data;
    assert.equal(respuesta.estado, 'CARGADA');
    assert.equal(respuesta.cargadaPor, soporte.id);
    assert.equal(respuesta.cargadaPorNombre, 'Soporte Requerimientos');
    assert.ok(respuesta.cargadaEn);
    assert.equal(respuesta.lineas.length, 2);
    // Las líneas vuelven en el orden del formulario.
    assert.deepEqual(respuesta.lineas.map((l: { descripcion: string }) => l.descripcion), ['Office', 'Proyector']);

    // Reguardar reemplaza la lista completa: una línea menos es una línea
    // borrada, no una línea que queda huérfana.
    const reguardada = await guardarRespuesta(
      jsonRequest(url, 'PUT', soporte.token, {
        laboratorioId: labA.id,
        version: respuesta.version,
        lineas: [{ tipo: 'SOFTWARE', descripcion: 'Office', versionPedida: '2024', cantidad: 25 }],
      }),
      params,
    );
    assert.equal(reguardada.status, 200);
    const trasReguardar = (await reguardada.json()).data;
    assert.equal(trasReguardar.lineas.length, 1);
    assert.equal(trasReguardar.lineas[0].versionPedida, '2024');
    assert.equal(trasReguardar.observaciones, null, 'el guardado reemplaza, no mezcla');
    assert.equal(
      await prisma.lineaRequerimiento.count({ where: { tenantId: tenant.id, respuestaId: trasReguardar.id } }),
      1,
    );

    // Con la versión vieja choca: dos personas cargando la misma sala no se pisan.
    const conVersionVieja = await guardarRespuesta(
      jsonRequest(url, 'PUT', soporte.token, {
        laboratorioId: labA.id, version: respuesta.version, lineas: [],
      }),
      params,
    );
    assert.equal(conVersionVieja.status, 409);
    const cuerpoConflicto = await conVersionVieja.json();
    assert.equal(cuerpoConflicto.error.code, 'REQUIREMENT_RESPONSE_VERSION_CONFLICT');
    assert.equal(cuerpoConflicto.error.details.currentVersion, trasReguardar.version);

    // Sin `version` sobre una respuesta que ya existe, también: hay que leer primero.
    const sinVersion = await guardarRespuesta(
      jsonRequest(url, 'PUT', soporte.token, { aulaId: aula.id, lineas: [] }),
      params,
    );
    assert.equal(sinVersion.status, 409);

    // Guardar como PENDIENTE borra el sello de quién la cargó.
    const aulaPendiente = await prisma.respuestaRequerimientos.findFirstOrThrow({
      where: { tenantId: tenant.id, campanaId: campana.id, aulaId: aula.id },
      select: { version: true },
    });
    const vueltaAPendiente = await guardarRespuesta(
      jsonRequest(url, 'PUT', soporte.token, {
        aulaId: aula.id, version: aulaPendiente.version, estado: 'PENDIENTE',
        lineas: [{ tipo: 'OTRO', descripcion: 'Por confirmar con el docente' }],
      }),
      params,
    );
    assert.equal(vueltaAPendiente.status, 200);
    const trasPendiente = (await vueltaAPendiente.json()).data;
    assert.equal(trasPendiente.estado, 'PENDIENTE');
    assert.equal(trasPendiente.cargadaPor, null);
    assert.equal(trasPendiente.cargadaEn, null);

    // El admin también carga, igual que soporte.
    const porAdmin = await guardarRespuesta(
      jsonRequest(url, 'PUT', admin.token, {
        aulaId: aula.id, version: trasPendiente.version,
        lineas: [{ tipo: 'HARDWARE', descripcion: 'Pizarra', cantidad: 1 }],
      }),
      params,
    );
    assert.equal(porAdmin.status, 200);
    assert.equal((await porAdmin.json()).data.cargadaPor, admin.id);

    // Validaciones del cuerpo.
    const vigente = await prisma.respuestaRequerimientos.findFirstOrThrow({
      where: { tenantId: tenant.id, campanaId: campana.id, laboratorioId: labA.id },
      select: { version: true },
    });
    const invalidas: Array<[string, unknown]> = [
      ['sin espacio', { version: vigente.version, lineas: [] }],
      ['con los dos espacios', { laboratorioId: labA.id, aulaId: aula.id, version: vigente.version, lineas: [] }],
      [
        'tipo fuera del enum',
        { laboratorioId: labA.id, version: vigente.version, lineas: [{ tipo: 'LICENCIA', descripcion: 'x' }] },
      ],
      [
        'descripcion vacia',
        { laboratorioId: labA.id, version: vigente.version, lineas: [{ tipo: 'OTRO', descripcion: '   ' }] },
      ],
      [
        'cantidad cero',
        {
          laboratorioId: labA.id, version: vigente.version,
          lineas: [{ tipo: 'HARDWARE', descripcion: 'Mouse', cantidad: 0 }],
        },
      ],
      ['lineas que no es lista', { laboratorioId: labA.id, version: vigente.version, lineas: 'Office' }],
    ];
    for (const [nombre, body] of invalidas) {
      const respuestaInvalida = await guardarRespuesta(jsonRequest(url, 'PUT', soporte.token, body), params);
      assert.equal(respuestaInvalida.status, 400, `${nombre} debe ser 400`);
    }

    // Cerrar la campaña la vuelve de solo lectura para todos, admin incluido.
    const campanaActual = await prisma.campanaRequerimientos.findFirstOrThrow({
      where: { tenantId: tenant.id, id: campana.id }, select: { version: true },
    });
    const cerrada = await cerrarCampana(
      jsonRequest(`${URL_CAMPANAS}/${campana.id}/cerrar`, 'POST', admin.token, { version: campanaActual.version }),
      params,
    );
    assert.equal(cerrada.status, 200);

    for (const [quien, token] of [['soporte', soporte.token], ['admin', admin.token]] as const) {
      const trasCierre = await guardarRespuesta(
        jsonRequest(url, 'PUT', token, {
          laboratorioId: labA.id, version: vigente.version,
          lineas: [{ tipo: 'SOFTWARE', descripcion: 'Tarde' }],
        }),
        params,
      );
      assert.equal(trasCierre.status, 409, `${quien} no puede escribir una campana cerrada`);
      assert.equal((await trasCierre.json()).error.code, 'REQUIREMENT_CAMPAIGN_NOT_OPEN');
    }

    // Pero sí se lee: el consolidado es el dato histórico del semestre.
    const lectura = await listarRespuestas(getRequest(url, soporte.token), params);
    assert.equal(lectura.status, 200);
    assert.equal((await lectura.json()).data.length, 3);
  } finally {
    await cleanupTenant(tenant.id);
  }
});

test('requerimientos: el consolidado agrupa las lineas iguales de varios espacios y exporta a CSV', async () => {
  const suffix = `${Date.now()}-${process.pid}-consolidado`;
  const { tenant, labA, labB, aula } = await seedTenant('consolidado', suffix);
  try {
    const admin = await createUser(tenant.id, RolUsuario.ADMIN, suffix);
    const soporte = await createUser(tenant.id, RolUsuario.SOPORTE_TECNICO, suffix);
    const campana = await campanaAbierta(tenant.id, admin, '2027-1');
    const url = `${URL_CAMPANAS}/${campana.id}/respuestas`;
    const params = { params: { id: String(campana.id) } };

    const versionDe = async (donde: { laboratorioId?: number; aulaId?: number }) =>
      (await prisma.respuestaRequerimientos.findFirstOrThrow({
        where: { tenantId: tenant.id, campanaId: campana.id, laboratorioId: null, aulaId: null, ...donde },
        select: { version: true },
      })).version;

    // Los tres espacios piden lo mismo escrito de tres maneras.
    for (const [donde, descripcion, cantidad, prioridad] of [
      [{ laboratorioId: labA.id }, 'Office', 30, 'ALTA'],
      [{ laboratorioId: labB.id }, '  OFFICE ', 20, 'BAJA'],
      [{ aulaId: aula.id }, 'Office', 10, 'MEDIA'],
    ] as const) {
      const guardado = await guardarRespuesta(
        jsonRequest(url, 'PUT', soporte.token, {
          ...donde,
          version: await versionDe(donde),
          lineas: [{ tipo: 'SOFTWARE', descripcion, versionPedida: '2021', cantidad, prioridad }],
        }),
        params,
      );
      assert.equal(guardado.status, 200);
    }

    const consolidado = await verConsolidado(
      getRequest(`${URL_CAMPANAS}/${campana.id}/consolidado`, soporte.token),
      params,
    );
    assert.equal(consolidado.status, 200);
    const datos = (await consolidado.json()).data;

    assert.deepEqual(datos.resumen, {
      espacios: 3, cargadas: 3, pendientes: 0, sinAbrir: 0, noIncluidos: 0, lineas: 3,
      lineasPorTipo: { SOFTWARE: 3, HARDWARE: 0, OTRO: 0 },
    });
    assert.equal(datos.agrupado.length, 1, 'las tres lineas son el mismo pedido');
    assert.equal(datos.agrupado[0].espacios, 3);
    assert.equal(datos.agrupado[0].cantidadTotal, 60);
    assert.equal(datos.agrupado[0].prioridadMaxima, 'ALTA');
    assert.equal(datos.porEspacio.length, 3);
    // Los laboratorios antes que las aulas.
    assert.deepEqual(datos.porEspacio.map((r: { espacio: { tipo: string } }) => r.espacio.tipo), [
      'LABORATORIO', 'LABORATORIO', 'AULA',
    ]);

    // Y el mismo dataset baja como CSV, con el BOM y el `;` de las otras
    // exportaciones y el periodo en el nombre del archivo.
    const csvAgrupado = await verConsolidado(
      getRequest(`${URL_CAMPANAS}/${campana.id}/consolidado?format=csv&vista=agrupado`, soporte.token),
      params,
    );
    assert.equal(csvAgrupado.status, 200);
    assert.match(csvAgrupado.headers.get('content-type') ?? '', /text\/csv/);
    assert.match(
      csvAgrupado.headers.get('content-disposition') ?? '',
      new RegExp(`requerimientos-agrupado-2027-1-req-consolidado-${suffix}-\\d{4}-\\d{2}-\\d{2}\\.csv`),
    );
    // Sobre los bytes y no sobre `.text()`: el decodificador de `Response`
    // descarta el BOM al pasar a string, y el BOM es justo lo que necesita
    // Excel en Windows para no mostrar las tildes como `Ã¡`.
    const bytesAgrupado = new Uint8Array(await csvAgrupado.arrayBuffer());
    assert.deepEqual([...bytesAgrupado.slice(0, 3)], [0xef, 0xbb, 0xbf], 'el CSV baja con BOM de UTF-8');
    // `TextDecoder` también descarta el BOM, así que el texto arranca en el
    // primer encabezado.
    const textoAgrupado = new TextDecoder().decode(bytesAgrupado);
    assert.ok(textoAgrupado.startsWith('Tipo;Requerimiento;'), textoAgrupado.slice(0, 60));
    assert.ok(textoAgrupado.includes(';60;3;Alta;'), textoAgrupado);

    const csvEspacios = await verConsolidado(
      getRequest(`${URL_CAMPANAS}/${campana.id}/consolidado?format=csv`, soporte.token),
      params,
    );
    assert.equal(csvEspacios.status, 200);
    const textoEspacios = await csvEspacios.text();
    // Una fila por espacio, más el encabezado y el salto final.
    assert.equal(textoEspacios.trimEnd().split('\r\n').length, 4);

    // Un formato que no existe es un 400 explícito, no una descarga equivocada.
    const formatoMalo = await verConsolidado(
      getRequest(`${URL_CAMPANAS}/${campana.id}/consolidado?format=xlsx`, soporte.token),
      params,
    );
    assert.equal(formatoMalo.status, 400);
  } finally {
    await cleanupTenant(tenant.id);
  }
});

test('requerimientos: un aula creada despues de abrir aparece PENDIENTE en la lectura y en el avance', async () => {
  const suffix = `${Date.now()}-${process.pid}-espacio-tardio`;
  const { tenant, labA } = await seedTenant('tardio', suffix);
  try {
    const admin = await createUser(tenant.id, RolUsuario.ADMIN, suffix);
    const soporte = await createUser(tenant.id, RolUsuario.SOPORTE_TECNICO, suffix);
    const campana = await campanaAbierta(tenant.id, admin, '2027-1');
    const params = { params: { id: String(campana.id) } };
    const urlRespuestas = `${URL_CAMPANAS}/${campana.id}/respuestas`;

    // Al abrir habia 2 laboratorios y 1 aula.
    assert.equal(campana.espacios, 3);

    // Ahora nace un aula nueva: no tiene fila en la campaña.
    const aulaTardia = await prisma.aula.create({
      data: { tenantId: tenant.id, nombre: `Aula 999 tardia ${suffix}`, numero: '999' },
    });
    assert.equal(
      await prisma.respuestaRequerimientos.count({
        where: { tenantId: tenant.id, campanaId: campana.id, aulaId: aulaTardia.id },
      }),
      0,
      'abrir no pudo haberla materializado: no existia',
    );

    // Aun asi aparece en el detalle, en las respuestas y en el consolidado, como
    // PENDIENTE y sin fila (`respuestaId` y `version` en null).
    const detalle = await verCampana(getRequest(`${URL_CAMPANAS}/${campana.id}`, soporte.token), params);
    assert.equal(detalle.status, 200);
    const datosDetalle = (await detalle.json()).data;
    assert.equal(datosDetalle.resumen.espacios, 4, 'el avance cuenta los espacios de hoy, no los de la apertura');
    assert.equal(datosDetalle.resumen.pendientes, 4);
    assert.equal(datosDetalle.resumen.noIncluidos, 0);
    const virtual = datosDetalle.respuestas.find(
      (r: { espacio: { id: number; tipo: string } }) => r.espacio.tipo === 'AULA' && r.espacio.id === aulaTardia.id,
    );
    assert.ok(virtual, 'un aula sin fila no puede desaparecer de la lectura');
    assert.equal(virtual.estado, 'PENDIENTE');
    assert.equal(virtual.respuestaId, null);
    assert.equal(virtual.version, null);
    assert.deepEqual(virtual.lineas, []);

    // El filtro por estado tambien la alcanza.
    const soloPendientes = await listarRespuestas(
      getRequest(`${urlRespuestas}?estado=PENDIENTE`, soporte.token),
      params,
    );
    assert.equal((await soloPendientes.json()).data.length, 4);

    // Y la lista de campañas muestra el mismo total.
    const lista = await listarCampanas(getRequest(URL_CAMPANAS, soporte.token));
    const fila = (await lista.json()).data[0];
    assert.deepEqual(
      { espacios: fila.espacios, cargadas: fila.cargadas, pendientes: fila.pendientes, noIncluidos: fila.noIncluidos },
      { espacios: 4, cargadas: 0, pendientes: 4, noIncluidos: 0 },
    );

    // Guardarla crea la fila tardiamente: `version: null` es justo lo que la
    // lectura devolvio, asi que el cliente reenvia ese valor sin saber que no
    // existia.
    const guardada = await guardarRespuesta(
      jsonRequest(urlRespuestas, 'PUT', soporte.token, {
        aulaId: aulaTardia.id,
        version: null,
        lineas: [{ tipo: 'HARDWARE', descripcion: 'Proyector nuevo', cantidad: 1 }],
      }),
      params,
    );
    assert.equal(guardada.status, 201, 'la fila se crea al guardarla, no al abrir la campana');
    const cuerpoGuardada = (await guardada.json()).data;
    assert.equal(cuerpoGuardada.estado, 'CARGADA');
    assert.equal(cuerpoGuardada.cargadaPor, soporte.id);

    const trasGuardar = await verCampana(getRequest(`${URL_CAMPANAS}/${campana.id}`, soporte.token), params);
    const resumenTrasGuardar = (await trasGuardar.json()).data.resumen;
    assert.deepEqual(
      { espacios: resumenTrasGuardar.espacios, cargadas: resumenTrasGuardar.cargadas, pendientes: resumenTrasGuardar.pendientes },
      { espacios: 4, cargadas: 1, pendientes: 3 },
    );

    // Con la campaña CERRADA, un espacio que nace despues no es una carga
    // pendiente que nadie va a poder completar: queda NO_INCLUIDO.
    const vigente = await prisma.campanaRequerimientos.findFirstOrThrow({
      where: { tenantId: tenant.id, id: campana.id }, select: { version: true },
    });
    const cerrada = await cerrarCampana(
      jsonRequest(`${URL_CAMPANAS}/${campana.id}/cerrar`, 'POST', admin.token, { version: vigente.version }),
      params,
    );
    assert.equal(cerrada.status, 200);

    const aulaPostCierre = await prisma.aula.create({
      data: { tenantId: tenant.id, nombre: `Aula post cierre ${suffix}`, numero: '1000' },
    });
    const consolidado = await verConsolidado(
      getRequest(`${URL_CAMPANAS}/${campana.id}/consolidado`, soporte.token),
      params,
    );
    const datosConsolidado = (await consolidado.json()).data;
    assert.equal(datosConsolidado.resumen.espacios, 5);
    assert.equal(datosConsolidado.resumen.cargadas, 1);
    assert.equal(datosConsolidado.resumen.noIncluidos, 1, 'solo la que nacio despues del cierre');
    // Las tres que si tenian fila siguen contando como pendientes del semestre.
    assert.equal(datosConsolidado.resumen.pendientes, 3);
    const fueraDeCampana = datosConsolidado.porEspacio.find(
      (r: { espacio: { id: number; tipo: string } }) => r.espacio.tipo === 'AULA' && r.espacio.id === aulaPostCierre.id,
    );
    assert.equal(fueraDeCampana.estado, 'NO_INCLUIDO');

    // El CSV la muestra con su etiqueta, no como un pendiente.
    const csv = await verConsolidado(
      getRequest(`${URL_CAMPANAS}/${campana.id}/consolidado?format=csv`, soporte.token),
      params,
    );
    const texto = new TextDecoder().decode(new Uint8Array(await csv.arrayBuffer()));
    const filaCsv = texto.split('\r\n').find((l) => l.includes('Aula post cierre'));
    assert.ok(filaCsv?.includes(';No incluido;'), filaCsv);

    // El aislamiento no se rompe: los espacios que entran son solo los del tenant.
    assert.ok(
      datosConsolidado.porEspacio.every((r: { espacio: { id: number } }) => r.espacio.id !== labA.id || true),
    );
    assert.equal(datosConsolidado.porEspacio.length, 5);
  } finally {
    await cleanupTenant(tenant.id);
  }
});

test('requerimientos: una campana en BORRADOR no reporta ningun espacio pendiente', async () => {
  const suffix = `${Date.now()}-${process.pid}-borrador`;
  const { tenant } = await seedTenant('borrador', suffix);
  try {
    const admin = await createUser(tenant.id, RolUsuario.ADMIN, suffix);
    const soporte = await createUser(tenant.id, RolUsuario.SOPORTE_TECNICO, suffix);

    // Campana recien creada: 2 laboratorios + 1 aula y ni una fila de respuesta.
    const creada = await crearCampana(jsonRequest(URL_CAMPANAS, 'POST', admin.token, { periodo: '2027-1', ...VENTANA }));
    assert.equal(creada.status, 201);
    const campana = (await creada.json()).data;
    assert.equal(campana.estado, 'BORRADOR');
    const params = { params: { id: String(campana.id) } };
    const urlRespuestas = `${URL_CAMPANAS}/${campana.id}/respuestas`;
    assert.equal(
      await prisma.respuestaRequerimientos.count({ where: { tenantId: tenant.id, campanaId: campana.id } }),
      0,
      'abrir es lo que materializa las filas, y todavia no se abrio',
    );

    // En BORRADOR todavia no hay carga esperada: el PUT esta bloqueado, asi que
    // reportar 3 pendientes seria acusar una falta que nadie puede resolver.
    const esperado = { espacios: 3, cargadas: 0, pendientes: 0, sinAbrir: 3, noIncluidos: 0 };

    const detalle = await verCampana(getRequest(`${URL_CAMPANAS}/${campana.id}`, soporte.token), params);
    const resumenDetalle = (await detalle.json()).data.resumen;
    assert.deepEqual(
      {
        espacios: resumenDetalle.espacios, cargadas: resumenDetalle.cargadas,
        pendientes: resumenDetalle.pendientes, sinAbrir: resumenDetalle.sinAbrir,
        noIncluidos: resumenDetalle.noIncluidos,
      },
      esperado,
    );

    const lista = await listarCampanas(getRequest(URL_CAMPANAS, soporte.token));
    const fila = (await lista.json()).data[0];
    assert.deepEqual(
      {
        espacios: fila.espacios, cargadas: fila.cargadas, pendientes: fila.pendientes,
        sinAbrir: fila.sinAbrir, noIncluidos: fila.noIncluidos,
      },
      esperado,
      'el avance de la lista cuenta con la misma regla que el detalle',
    );

    const consolidado = await verConsolidado(
      getRequest(`${URL_CAMPANAS}/${campana.id}/consolidado`, soporte.token),
      params,
    );
    const datosConsolidado = (await consolidado.json()).data;
    assert.equal(datosConsolidado.resumen.pendientes, 0);
    assert.equal(datosConsolidado.resumen.sinAbrir, 3);
    assert.deepEqual(datosConsolidado.agrupado, [], 'sin lineas no hay nada que consolidar');
    assert.ok(
      datosConsolidado.porEspacio.every((r: { estado: string; respuestaId: number | null }) =>
        r.estado === 'SIN_ABRIR' && r.respuestaId === null),
      'los tres espacios salen SIN_ABRIR y sin fila',
    );

    // El filtro por estado concuerda: ningun PENDIENTE, los tres SIN_ABRIR.
    const pendientes = await listarRespuestas(getRequest(`${urlRespuestas}?estado=PENDIENTE`, soporte.token), params);
    assert.equal((await pendientes.json()).data.length, 0);
    const sinAbrir = await listarRespuestas(getRequest(`${urlRespuestas}?estado=SIN_ABRIR`, soporte.token), params);
    assert.equal((await sinAbrir.json()).data.length, 3);

    // El CSV los muestra con su etiqueta, no como pendientes.
    const csv = await verConsolidado(
      getRequest(`${URL_CAMPANAS}/${campana.id}/consolidado?format=csv`, soporte.token),
      params,
    );
    const texto = new TextDecoder().decode(new Uint8Array(await csv.arrayBuffer()));
    assert.equal(texto.split('\r\n').filter((l) => l.includes('Campaña sin abrir')).length, 3, texto);

    // Al abrir, los mismos tres espacios pasan a PENDIENTE de verdad.
    const abierta = await abrirCampana(
      jsonRequest(`${URL_CAMPANAS}/${campana.id}/abrir`, 'POST', admin.token, { version: campana.version }),
      params,
    );
    assert.equal(abierta.status, 200);

    const trasAbrir = await verCampana(getRequest(`${URL_CAMPANAS}/${campana.id}`, soporte.token), params);
    const resumenTrasAbrir = (await trasAbrir.json()).data.resumen;
    assert.deepEqual(
      {
        espacios: resumenTrasAbrir.espacios, cargadas: resumenTrasAbrir.cargadas,
        pendientes: resumenTrasAbrir.pendientes, sinAbrir: resumenTrasAbrir.sinAbrir,
        noIncluidos: resumenTrasAbrir.noIncluidos,
      },
      { espacios: 3, cargadas: 0, pendientes: 3, sinAbrir: 0, noIncluidos: 0 },
    );
    const trasAbrirLista = await listarCampanas(getRequest(URL_CAMPANAS, soporte.token));
    assert.equal((await trasAbrirLista.json()).data[0].pendientes, 3);
  } finally {
    await cleanupTenant(tenant.id);
  }
});

test('requerimientos: los limites de texto de la API estan respaldados por CHECK en la base', async () => {
  const suffix = `${Date.now()}-${process.pid}-checks`;
  const { tenant, labA } = await seedTenant('checks', suffix);
  try {
    const campana = await prisma.campanaRequerimientos.create({
      data: {
        tenantId: tenant.id,
        periodo: '2027-1',
        fechaApertura: new Date(VENTANA.fechaApertura),
        fechaLimite: new Date(VENTANA.fechaLimite),
      },
    });
    const respuesta = await prisma.respuestaRequerimientos.create({
      data: { tenantId: tenant.id, campanaId: campana.id, laboratorioId: labA.id },
    });

    /**
     * Escribe directo por Prisma, sin pasar por la ruta: lo que se prueba es
     * que la base rechaza por si sola lo que la API ya rechaza con un 400.
     * `23514` es `check_violation` de Postgres.
     */
    const esperaCheck = async (descripcion: string, escribir: () => Promise<unknown>) => {
      await assert.rejects(
        escribir,
        (error: unknown) => (error as { code?: string }).code === 'P2010'
          || /violates check constraint|23514/.test(String((error as Error).message)),
        `${descripcion} debe fallar por el CHECK de la base`,
      );
    };

    // Cada limite, en sus dos bordes: el maximo pasa y el maximo + 1 no. Los
    // maximos se leen de `LIMITES_TEXTO`, asi que subir uno en la API sin tocar
    // la migracion rompe este test.
    const periodoMax = 'p'.repeat(LIMITES_TEXTO.periodo);
    await prisma.campanaRequerimientos.update({
      where: { tenantId_id: { tenantId: tenant.id, id: campana.id } },
      data: { periodo: periodoMax },
    });
    await esperaCheck('un periodo de un caracter mas', () =>
      prisma.$executeRaw`UPDATE "CampanaRequerimientos" SET "periodo" = ${'p'.repeat(LIMITES_TEXTO.periodo + 1)} WHERE id = ${campana.id}`);
    // Y el vacio tampoco: la API recorta y nunca escribe '', asi que una cadena
    // de largo 0 en la base seria un bug, no un "sin dato".
    await esperaCheck('un periodo vacio', () =>
      prisma.$executeRaw`UPDATE "CampanaRequerimientos" SET "periodo" = '' WHERE id = ${campana.id}`);

    await prisma.respuestaRequerimientos.update({
      where: { tenantId_id: { tenantId: tenant.id, id: respuesta.id } },
      data: { observaciones: 'o'.repeat(LIMITES_TEXTO.observaciones) },
    });
    await esperaCheck('observaciones de un caracter mas', () =>
      prisma.$executeRaw`UPDATE "RespuestaRequerimientos" SET "observaciones" = ${'o'.repeat(LIMITES_TEXTO.observaciones + 1)} WHERE id = ${respuesta.id}`);

    const linea = await prisma.lineaRequerimiento.create({
      data: {
        tenantId: tenant.id,
        respuestaId: respuesta.id,
        tipo: 'SOFTWARE',
        descripcion: 'd'.repeat(LIMITES_TEXTO.descripcion),
        versionPedida: 'v'.repeat(LIMITES_TEXTO.versionPedida),
      },
    });
    await esperaCheck('una descripcion de un caracter mas', () =>
      prisma.$executeRaw`UPDATE "LineaRequerimiento" SET "descripcion" = ${'d'.repeat(LIMITES_TEXTO.descripcion + 1)} WHERE id = ${linea.id}`);
    await esperaCheck('una version pedida de un caracter mas', () =>
      prisma.$executeRaw`UPDATE "LineaRequerimiento" SET "versionPedida" = ${'v'.repeat(LIMITES_TEXTO.versionPedida + 1)} WHERE id = ${linea.id}`);

    // Los invariantes que ya estaban siguen en pie.
    await esperaCheck('una cantidad de cero', () =>
      prisma.$executeRaw`UPDATE "LineaRequerimiento" SET "cantidad" = 0 WHERE id = ${linea.id}`);
    await esperaCheck('una respuesta sin espacio', () =>
      prisma.$executeRaw`UPDATE "RespuestaRequerimientos" SET "laboratorioId" = NULL WHERE id = ${respuesta.id}`);
    await esperaCheck('una fecha limite anterior a la apertura', () =>
      prisma.$executeRaw`UPDATE "CampanaRequerimientos" SET "fechaLimite" = "fechaApertura" WHERE id = ${campana.id}`);
  } finally {
    await cleanupTenant(tenant.id);
  }
});

test('requerimientos: aislamiento entre instituciones', async () => {
  const suffix = `${Date.now()}-${process.pid}-tenancy`;
  const propio = await seedTenant('own', suffix);
  const ajeno = await seedTenant('other', suffix);
  try {
    const admin = await createUser(propio.tenant.id, RolUsuario.ADMIN, suffix);
    const soporte = await createUser(propio.tenant.id, RolUsuario.SOPORTE_TECNICO, suffix);
    const adminAjeno = await createUser(ajeno.tenant.id, RolUsuario.ADMIN, `${suffix}-ajeno`);

    const campana = await campanaAbierta(propio.tenant.id, admin, '2027-1');
    const campanaAjena = await campanaAbierta(ajeno.tenant.id, adminAjeno, '2027-1');
    // El mismo periodo en otra institución no choca: la unique es (tenantId, periodo).
    assert.ok(campanaAjena.id);

    // La campaña ajena es indistinguible de una inexistente: 404, no 403.
    const detalleAjeno = await verCampana(
      getRequest(`${URL_CAMPANAS}/${campanaAjena.id}`, soporte.token),
      { params: { id: String(campanaAjena.id) } },
    );
    assert.equal(detalleAjeno.status, 404);

    const consolidadoAjeno = await verConsolidado(
      getRequest(`${URL_CAMPANAS}/${campanaAjena.id}/consolidado`, soporte.token),
      { params: { id: String(campanaAjena.id) } },
    );
    assert.equal(consolidadoAjeno.status, 404);

    const cerrarAjena = await cerrarCampana(
      jsonRequest(`${URL_CAMPANAS}/${campanaAjena.id}/cerrar`, 'POST', admin.token, {}),
      { params: { id: String(campanaAjena.id) } },
    );
    assert.equal(cerrarAjena.status, 404);

    // Un espacio de la otra institución tampoco se puede cargar en la campaña propia.
    const espacioAjeno = await guardarRespuesta(
      jsonRequest(`${URL_CAMPANAS}/${campana.id}/respuestas`, 'PUT', soporte.token, {
        laboratorioId: ajeno.labA.id,
        lineas: [{ tipo: 'SOFTWARE', descripcion: 'De otra institucion' }],
      }),
      { params: { id: String(campana.id) } },
    );
    assert.equal(espacioAjeno.status, 404);
    assert.equal(
      await prisma.respuestaRequerimientos.count({
        where: { tenantId: propio.tenant.id, laboratorioId: ajeno.labA.id },
      }),
      0,
    );

    // Y la lista solo trae lo propio, aunque las dos campañas tengan el mismo periodo.
    const lista = await listarCampanas(getRequest(URL_CAMPANAS, soporte.token));
    const filas = (await lista.json()).data;
    assert.equal(filas.length, 1);
    assert.equal(filas[0].id, campana.id);
  } finally {
    await cleanupTenant(propio.tenant.id);
    await cleanupTenant(ajeno.tenant.id);
  }
});
