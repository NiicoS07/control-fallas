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
import { POST as createTicket, GET as listTickets } from '../src/app/api/tickets/route';
import { GET as getTicket } from '../src/app/api/tickets/[id]/route';
import { POST as closeTicket } from '../src/app/api/tickets/[id]/close/route';
import { POST as reopenTicket } from '../src/app/api/tickets/[id]/reabrir/route';
import { PATCH as cancelTicket } from '../src/app/api/tickets/[id]/cancelar/route';
import { PATCH as updateItem } from '../src/app/api/tickets/items/[id]/route';
import { PATCH as markResult } from '../src/app/api/tickets/items/[id]/resultado/route';
import { POST as linkFailure } from '../src/app/api/tickets/items/[id]/falla/route';

/**
 * SOLICITUD: el tipo de reporte para pedir instalar o cambiar algo.
 *
 * Lo que esta suite defiende, porque es lo que la distingue de una falla y lo
 * que ninguna prueba manual deja ver: que **nada de lo que le pase a una
 * solicitud mueve el `estadoTecnico` de un equipo** (crearla, ejecutarla,
 * cerrarla, cancelarla, reabrirla), y que un equipo que falla no cierra la
 * solicitud completa.
 */

type Escenario = Awaited<ReturnType<typeof crearEscenario>>;

async function crearEscenario(etiqueta: string) {
  const suffix = `${etiqueta}-${Date.now()}-${process.pid}-${Math.floor(Math.random() * 1e6)}`;
  const tenant = await prisma.tenant.create({
    data: { status: TenantStatus.ACTIVE, slug: `solic-${suffix}`, nombre: `Solic ${suffix}` },
  });
  const credential = await prisma.credencialDocente.create({
    data: { tenantId: tenant.id, username: `solic-${suffix}`, passwordHash: 'integration-not-used' },
  });
  const usuario = (nombre: string, rol: RolUsuario) => prisma.usuario.create({
    data: {
      tenantId: tenant.id, email: `solic-${nombre}-${suffix}@example.test`, nombre, apellido: 'Solic',
      rut: `SOLIC-${nombre}-${suffix}`, telefono: '900000000', rol, activo: true,
      accountState: UserAccountState.ACTIVE, emailVerificado: true,
      authCredential: { create: { passwordHash: 'integration-not-used' } },
    },
  });
  const support = await usuario('soporte', RolUsuario.SOPORTE_TECNICO);
  const otherSupport = await usuario('ajeno', RolUsuario.SOPORTE_TECNICO);
  const admin = await usuario('admin', RolUsuario.ADMIN);
  const laboratorio = await prisma.laboratorio.create({ data: { tenantId: tenant.id, nombre: `Lab ${suffix}` } });
  await prisma.credencialDocente.update({ where: { id: credential.id }, data: { laboratorioId: laboratorio.id } });
  const tipoEquipo = await prisma.tipoEquipo.create({ data: { tenantId: tenant.id, nombre: `Tipo ${suffix}` } });
  const equipo = (etiquetaEquipo: string, conCredencial = false) => prisma.equipo.create({
    data: {
      tenantId: tenant.id, tipoId: tipoEquipo.id, codigoQR: `SOLIC-${etiquetaEquipo}-${suffix}`,
      laboratorioId: laboratorio.id, estadoTecnico: 'OK',
      ...(conCredencial ? { credencialDocenteId: credential.id } : {}),
    },
  });
  // La credencial pertenece al laboratorio, aunque no haya un PC docente.
  const equipoDocente = await equipo('D', true);
  const equipoA = await equipo('A');
  const equipoB = await equipo('B');
  const tipoFalla = await prisma.tipoFalla.create({
    data: { tenantId: tenant.id, nombre: `Red ${suffix}`, tipoReporte: 'FALLA' },
  });
  const categoria = await prisma.categoriaMantencion.create({
    data: { tenantId: tenant.id, nombre: `Software faltante ${suffix}` },
  });
  const sesion = (usuarioLocal: { id: string; rol: RolUsuario; authEpoch: number; email: string }) =>
    issueAccessSession({
      kind: 'USER', id: usuarioLocal.id, tenantId: tenant.id, tenantAccessEpoch: 0,
      role: usuarioLocal.rol, authEpoch: usuarioLocal.authEpoch, email: usuarioLocal.email,
    });
  const credentialSession = await issueAccessSession({
    kind: 'DESKTOP_CREDENTIAL', id: credential.id, tenantId: tenant.id, tenantAccessEpoch: 0,
    role: 'DESKTOP_CREDENTIAL', authEpoch: credential.authEpoch, username: credential.username,
  });
  return {
    tenant, credential, support, otherSupport, admin, laboratorio, tipoEquipo,
    equipoDocente, equipoA, equipoB, tipoFalla, categoria,
    credentialToken: credentialSession.accessToken,
    supportToken: (await sesion(support)).accessToken,
    otherSupportToken: (await sesion(otherSupport)).accessToken,
    adminToken: (await sesion(admin)).accessToken,
  };
}

async function limpiar(e: Escenario) {
  const usuarios = [e.support.id, e.otherSupport.id, e.admin.id];
  await prisma.idempotencyRecord.deleteMany({ where: { principalId: { in: [e.credential.id, ...usuarios] } } });
  await prisma.eventDelivery.deleteMany({ where: { event: { tenantId: e.tenant.id } } });
  await prisma.domainEvent.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.auditLog.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.historialEquipo.deleteMany({ where: { tenantId: e.tenant.id } });
  // Antes que los tickets: su FK a Ticket es compuesta y arrastra tenantId, que
  // es NOT NULL, así que un SET NULL en cascada fallaría.
  await prisma.registroMantencion.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.comentarioTicket.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.ticketReapertura.deleteMany({ where: { tenantId: e.tenant.id } });
  // Las fallas derivadas apuntan con RESTRICT al item de la solicitud del que
  // salieron: se borran primero o el borrado de items queda bloqueado.
  await prisma.ticket.deleteMany({ where: { tenantId: e.tenant.id, solicitudItemOrigenId: { not: null } } });
  await prisma.ticketEquipoItem.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.ticket.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.equipo.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.categoriaMantencion.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.tipoFalla.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.tipoEquipo.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.credencialDocente.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.laboratorio.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.authCredential.deleteMany({ where: { userId: { in: usuarios } } });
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

/** Lo que estas pruebas leen de la respuesta: `data` en el camino feliz, `error` si no. */
type RespuestaApi = {
  data?: {
    id?: number;
    falla?: { id?: number };
    registroMantencionId?: number | null;
    itemsEquipo?: Array<{ fallasDerivadas: Array<{ id: number }> }>;
    solicitudItemOrigen?: { ticketId?: number } | null;
  };
  error?: { code?: string; message?: string; details?: Record<string, unknown> };
};

const cuerpo = async (response: Response) => (await response.json()) as RespuestaApi;

/** Crea una solicitud y la deja tomada por el soporte del escenario. */
async function crearSolicitud(e: Escenario, body: Record<string, unknown>) {
  const response = await createTicket(pedir('/api/tickets', 'POST', e.credentialToken, {
    tipo: 'SOLICITUD', titulo: 'Instalar AlmaLinux', descripcionGeneral: 'Instalar AlmaLinux 9 en la sala',
    ...body,
  }));
  const payload = await cuerpo(response);
  assert.equal(response.status, 201, `esperaba 201, vino ${response.status}: ${JSON.stringify(payload)}`);
  const ticketId = Number(payload.data?.id);
  await prisma.ticket.update({
    where: { tenantId_id: { tenantId: e.tenant.id, id: ticketId } },
    data: { asignadoA: e.support.id, asignadoANombre: 'Soporte Solic', version: { increment: 1 } },
  });
  const items = await prisma.ticketEquipoItem.findMany({
    where: { tenantId: e.tenant.id, ticketId }, orderBy: { equipoId: 'asc' },
  });
  return { ticketId, items };
}

const marcar = (e: Escenario, itemId: number, body: Record<string, unknown>, token = e.supportToken) =>
  markResult(pedir(`/api/tickets/items/${itemId}/resultado`, 'PATCH', token, body), { params: { id: String(itemId) } });

test('solicitud.create: no cambia el estadoTecnico de ningun equipo ni anota historial', async () => {
  const e = await crearEscenario('crea');
  try {
    const { ticketId, items } = await crearSolicitud(e, {
      equipos: [{ equipoId: e.equipoA.id, descripcion: 'AlmaLinux 9.4' }],
    });

    const ticket = await prisma.ticket.findUniqueOrThrow({ where: { id: ticketId } });
    assert.equal(ticket.tipo, 'SOLICITUD');
    assert.equal(ticket.estado, 'PENDIENTE');
    assert.equal(ticket.alcanceEspacioCompleto, false);
    assert.equal(items.length, 1);
    assert.equal(items[0].resultado, 'PENDIENTE');
    assert.equal(items[0].detalle, null);

    // Lo que da nombre al ticket: nada esta roto.
    const equipo = await prisma.equipo.findUniqueOrThrow({ where: { id: e.equipoA.id } });
    assert.equal(equipo.estadoTecnico, 'OK');
    assert.equal(equipo.version, e.equipoA.version, 'el equipo no deberia haberse tocado');
    assert.equal(await prisma.historialEquipo.count({ where: { tenantId: e.tenant.id } }), 0);
    // Y no emitio ningun evento de equipo (solo ticket e items).
    assert.equal(
      await prisma.domainEvent.count({ where: { tenantId: e.tenant.id, aggregateType: 'EQUIPMENT' } }), 0,
    );
  } finally {
    await limpiar(e);
  }
});

test('solicitud.create: acepta el laboratorio completo y equipos concretos a la vez', async () => {
  const e = await crearEscenario('alcance');
  try {
    const { ticketId, items } = await crearSolicitud(e, {
      alcanceEspacioCompleto: true,
      equipos: [{ equipoId: e.equipoA.id, descripcion: 'Con la ISO nueva' }],
      categoriaMantencionId: e.categoria.id,
    });

    const ticket = await prisma.ticket.findUniqueOrThrow({ where: { id: ticketId } });
    assert.equal(ticket.alcanceEspacioCompleto, true);
    assert.equal(ticket.categoriaMantencionId, e.categoria.id);
    assert.equal(ticket.laboratorioId, e.laboratorio.id);
    // Los tres equipos del laboratorio, incluido el que porta la credencial, y
    // sin duplicar el que vino nombrado a mano.
    assert.deepEqual(
      items.map((item) => item.equipoId).sort((a, b) => a - b),
      [e.equipoDocente.id, e.equipoA.id, e.equipoB.id].sort((a, b) => a - b),
    );
    assert.ok(items.every((item) => item.resultado === 'PENDIENTE'));
    // El nombrado a mano conserva su descripcion; los del alcance heredan la general.
    const nombrado = items.find((item) => item.equipoId === e.equipoA.id)!;
    assert.equal(nombrado.descripcionFalla, 'Con la ISO nueva');
    const porAlcance = items.find((item) => item.equipoId === e.equipoB.id)!;
    assert.equal(porAlcance.descripcionFalla, 'Instalar AlmaLinux 9 en la sala');
    // Ningun equipo cambio de estado.
    const equipos = await prisma.equipo.findMany({ where: { tenantId: e.tenant.id } });
    assert.ok(equipos.every((equipo) => equipo.estadoTecnico === 'OK'));
  } finally {
    await limpiar(e);
  }
});

test('solicitud.create: titulo y descripcion son obligatorios, y sin alcance ni equipos da 400', async () => {
  const e = await crearEscenario('obligatorios');
  try {
    const sinTitulo = await createTicket(pedir('/api/tickets', 'POST', e.credentialToken, {
      tipo: 'SOLICITUD', descripcionGeneral: 'Algo', equipos: [{ equipoId: e.equipoA.id }],
    }));
    assert.equal(sinTitulo.status, 400);

    const sinDescripcion = await createTicket(pedir('/api/tickets', 'POST', e.credentialToken, {
      tipo: 'SOLICITUD', titulo: 'Algo', equipos: [{ equipoId: e.equipoA.id }],
    }));
    assert.equal(sinDescripcion.status, 400);

    const sinAlcance = await createTicket(pedir('/api/tickets', 'POST', e.credentialToken, {
      tipo: 'SOLICITUD', titulo: 'Algo', descripcionGeneral: 'Algo', equipos: [],
    }));
    assert.equal(sinAlcance.status, 400);

    // Una falla sigue sin exigir titulo.
    const falla = await createTicket(pedir('/api/tickets', 'POST', e.credentialToken, {
      tipo: 'FALLA', equipos: [{ equipoId: e.equipoA.id, descripcion: 'No prende' }],
    }));
    assert.equal(falla.status, 201);
    assert.equal(await prisma.ticket.count({ where: { tenantId: e.tenant.id, tipo: 'SOLICITUD' } }), 0);
  } finally {
    await limpiar(e);
  }
});

test('solicitud.create: una solicitud abierta no bloquea reportar una falla del mismo equipo, ni al reves', async () => {
  const e = await crearEscenario('sin-conflicto');
  try {
    await crearSolicitud(e, { equipos: [{ equipoId: e.equipoA.id, descripcion: 'Office' }] });

    // La falla pasa: la solicitud no ocupa el equipo.
    const falla = await createTicket(pedir('/api/tickets', 'POST', e.credentialToken, {
      tipo: 'FALLA', equipos: [{ equipoId: e.equipoA.id, descripcion: 'Sin red' }],
    }));
    assert.equal(falla.status, 201, JSON.stringify(await cuerpo(falla)));

    // Y con la falla abierta todavia se puede pedir otra instalacion.
    const otraSolicitud = await createTicket(pedir('/api/tickets', 'POST', e.credentialToken, {
      tipo: 'SOLICITUD', titulo: 'Otra', descripcionGeneral: 'Instalar AutoCAD',
      equipos: [{ equipoId: e.equipoA.id }],
    }));
    assert.equal(otraSolicitud.status, 201, JSON.stringify(await cuerpo(otraSolicitud)));

    // Dos fallas sobre el mismo equipo siguen chocando: eso no cambio.
    const fallaRepetida = await createTicket(pedir('/api/tickets', 'POST', e.credentialToken, {
      tipo: 'FALLA', equipos: [{ equipoId: e.equipoA.id, descripcion: 'Otra vez' }],
    }));
    assert.equal(fallaRepetida.status, 409);
    assert.equal((await cuerpo(fallaRepetida)).error?.code, 'EQUIPO_CON_TICKET_ACTIVO');
  } finally {
    await limpiar(e);
  }
});

test('solicitud.item.result: aplicar a unos y fallar otros deja la solicitud abierta', async () => {
  const e = await crearEscenario('resultados');
  try {
    const { ticketId, items } = await crearSolicitud(e, {
      equipos: [{ equipoId: e.equipoA.id }, { equipoId: e.equipoB.id }],
    });
    const itemA = items.find((item) => item.equipoId === e.equipoA.id)!;
    const itemB = items.find((item) => item.equipoId === e.equipoB.id)!;

    const aplicado = await marcar(e, itemA.id, { resultado: 'APLICADO', detalle: 'AlmaLinux 9.4, USB' });
    assert.equal(aplicado.status, 200, JSON.stringify(await cuerpo(aplicado)));
    // Primer resultado: la solicitud pasa a EN_REVISION.
    assert.equal((await prisma.ticket.findUniqueOrThrow({ where: { id: ticketId } })).estado, 'EN_REVISION');

    const conFalla = await marcar(e, itemB.id, { resultado: 'CON_FALLA', detalle: 'Kernel panic al arrancar' });
    assert.equal(conFalla.status, 200, JSON.stringify(await cuerpo(conFalla)));

    const ticket = await prisma.ticket.findUniqueOrThrow({ where: { id: ticketId } });
    // Lo central: un equipo con falla NO cierra la solicitud.
    assert.equal(ticket.estado, 'EN_REVISION');
    const guardados = await prisma.ticketEquipoItem.findMany({ where: { ticketId }, orderBy: { id: 'asc' } });
    assert.equal(guardados.find((item) => item.id === itemA.id)!.resultado, 'APLICADO');
    assert.equal(guardados.find((item) => item.id === itemA.id)!.estado, 'REPARADO');
    assert.equal(guardados.find((item) => item.id === itemB.id)!.resultado, 'CON_FALLA');
    assert.equal(guardados.find((item) => item.id === itemB.id)!.estado, 'PENDIENTE');
    assert.equal(guardados.find((item) => item.id === itemB.id)!.detalle, 'Kernel panic al arrancar');

    // Ningun equipo cambio de estado tecnico, tampoco el que fallo.
    const equipos = await prisma.equipo.findMany({ where: { tenantId: e.tenant.id } });
    assert.ok(equipos.every((equipo) => equipo.estadoTecnico === 'OK'), JSON.stringify(equipos.map((eq) => eq.estadoTecnico)));

    // Y no se puede cerrar mientras quede uno con falla.
    const cierre = await closeTicket(
      pedir(`/api/tickets/${ticketId}/close`, 'POST', e.supportToken, { comentario: 'Listo' }),
      { params: { id: String(ticketId) } },
    );
    assert.equal(cierre.status, 409);
    const payload = await cuerpo(cierre);
    assert.deepEqual(
      (payload.error?.details?.equipos as Array<{ itemId: number }>).map((item) => item.itemId),
      [itemB.id],
    );

    // Reintentar: vuelve a PENDIENTE y el ticket sigue abierto.
    const reintento = await marcar(e, itemB.id, { resultado: 'PENDIENTE' });
    assert.equal(reintento.status, 200, JSON.stringify(await cuerpo(reintento)));
    assert.equal((await prisma.ticketEquipoItem.findUniqueOrThrow({ where: { id: itemB.id } })).resultado, 'PENDIENTE');

    // Al aplicarlo, queda lista para cerrar.
    const segundo = await marcar(e, itemB.id, { resultado: 'APLICADO' });
    assert.equal(segundo.status, 200, JSON.stringify(await cuerpo(segundo)));
    assert.equal((await prisma.ticket.findUniqueOrThrow({ where: { id: ticketId } })).estado, 'REPARADO');
  } finally {
    await limpiar(e);
  }
});

test('solicitud.item.result: CON_FALLA y OMITIDO exigen detalle, y un resultado inventado da 400', async () => {
  const e = await crearEscenario('detalle');
  try {
    const { items } = await crearSolicitud(e, { equipos: [{ equipoId: e.equipoA.id }] });

    for (const resultado of ['CON_FALLA', 'OMITIDO']) {
      const response = await marcar(e, items[0].id, { resultado });
      assert.equal(response.status, 400, `${resultado}: esperaba 400, vino ${response.status}`);
    }
    const invalido = await marcar(e, items[0].id, { resultado: 'CASI' });
    assert.equal(invalido.status, 400);
    assert.equal((await prisma.ticketEquipoItem.findUniqueOrThrow({ where: { id: items[0].id } })).resultado, 'PENDIENTE');
  } finally {
    await limpiar(e);
  }
});

test('solicitud.close: con equipos omitidos exige comentario, marca excepciones y anota la mantencion', async () => {
  const e = await crearEscenario('omitidos');
  try {
    const { ticketId, items } = await crearSolicitud(e, {
      equipos: [{ equipoId: e.equipoA.id }, { equipoId: e.equipoB.id }],
      categoriaMantencionId: e.categoria.id,
    });
    await marcar(e, items[0].id, { resultado: 'APLICADO' });
    await marcar(e, items[1].id, { resultado: 'OMITIDO', detalle: 'El equipo esta de baja' });

    const sinComentario = await closeTicket(
      pedir(`/api/tickets/${ticketId}/close`, 'POST', e.supportToken, {}),
      { params: { id: String(ticketId) } },
    );
    assert.equal(sinComentario.status, 400, JSON.stringify(await cuerpo(sinComentario)));
    assert.equal((await prisma.ticket.findUniqueOrThrow({ where: { id: ticketId } })).estado, 'REPARADO');

    const conComentario = await closeTicket(
      pedir(`/api/tickets/${ticketId}/close`, 'POST', e.supportToken, { comentario: 'Un equipo quedo fuera, esta de baja' }),
      { params: { id: String(ticketId) } },
    );
    const payload = await cuerpo(conComentario);
    assert.equal(conComentario.status, 200, JSON.stringify(payload));

    const ticket = await prisma.ticket.findUniqueOrThrow({ where: { id: ticketId } });
    assert.equal(ticket.estado, 'CERRADO');
    assert.equal(ticket.cerradoConExcepciones, true);
    // El cierre no toco ningun equipo.
    const equipos = await prisma.equipo.findMany({ where: { tenantId: e.tenant.id } });
    assert.ok(equipos.every((equipo) => equipo.estadoTecnico === 'OK'));
    assert.equal(await prisma.historialEquipo.count({ where: { tenantId: e.tenant.id } }), 0);

    // Y quedo anotada en la bitacora interna (RF040).
    const registro = await prisma.registroMantencion.findFirstOrThrow({ where: { tenantId: e.tenant.id } });
    assert.equal(registro.ticketId, ticketId);
    assert.equal(registro.categoriaId, e.categoria.id);
    assert.equal(registro.laboratorioId, e.laboratorio.id);
    assert.equal(registro.clase, 'MEJORA');
    assert.match(registro.descripcion, /1 de 2 equipos aplicados/);
    assert.equal(payload.data?.registroMantencionId, registro.id);
  } finally {
    await limpiar(e);
  }
});

test('solicitud.close: sin equipos omitidos no exige comentario y no queda con excepciones', async () => {
  const e = await crearEscenario('limpia');
  try {
    const { ticketId, items } = await crearSolicitud(e, {
      equipos: [{ equipoId: e.equipoA.id }], categoriaMantencionId: e.categoria.id,
    });
    await marcar(e, items[0].id, { resultado: 'APLICADO', detalle: 'AlmaLinux 9.4' });

    const response = await closeTicket(
      pedir(`/api/tickets/${ticketId}/close`, 'POST', e.supportToken, {}),
      { params: { id: String(ticketId) } },
    );
    assert.equal(response.status, 200, JSON.stringify(await cuerpo(response)));
    const ticket = await prisma.ticket.findUniqueOrThrow({ where: { id: ticketId } });
    assert.equal(ticket.estado, 'CERRADO');
    assert.equal(ticket.cerradoConExcepciones, false);
  } finally {
    await limpiar(e);
  }
});

test('solicitud.close: sin categoria no se puede anotar el registro, y es un 400 con el motivo', async () => {
  const e = await crearEscenario('sin-categoria');
  try {
    const { ticketId, items } = await crearSolicitud(e, { equipos: [{ equipoId: e.equipoA.id }] });
    await marcar(e, items[0].id, { resultado: 'APLICADO' });

    const sinCategoria = await closeTicket(
      pedir(`/api/tickets/${ticketId}/close`, 'POST', e.supportToken, {}),
      { params: { id: String(ticketId) } },
    );
    assert.equal(sinCategoria.status, 400, JSON.stringify(await cuerpo(sinCategoria)));
    assert.equal((await prisma.ticket.findUniqueOrThrow({ where: { id: ticketId } })).estado, 'REPARADO');

    // La categoria se puede pasar en el cierre, sin tocar la solicitud.
    const conCategoria = await closeTicket(
      pedir(`/api/tickets/${ticketId}/close`, 'POST', e.supportToken, { categoriaId: e.categoria.id }),
      { params: { id: String(ticketId) } },
    );
    assert.equal(conCategoria.status, 200, JSON.stringify(await cuerpo(conCategoria)));
    assert.equal(await prisma.registroMantencion.count({ where: { tenantId: e.tenant.id } }), 1);
  } finally {
    await limpiar(e);
  }
});

test('solicitud.item.linkFailure: desde un equipo CON_FALLA nace una falla enlazada que si reporta el equipo', async () => {
  const e = await crearEscenario('enlazada');
  try {
    const { ticketId, items } = await crearSolicitud(e, { equipos: [{ equipoId: e.equipoA.id }] });
    await marcar(e, items[0].id, { resultado: 'CON_FALLA', detalle: 'Kernel panic' });

    const response = await linkFailure(
      pedir(`/api/tickets/items/${items[0].id}/falla`, 'POST', e.supportToken, {
        descripcion: 'No arranca despues de la instalacion', tipoFallaId: e.tipoFalla.id, prioridad: 'ALTA',
      }),
      { params: { id: String(items[0].id) } },
    );
    const payload = await cuerpo(response);
    assert.equal(response.status, 201, JSON.stringify(payload));

    const falla = await prisma.ticket.findUniqueOrThrow({
      where: { id: Number(payload.data?.falla?.id) }, include: { itemsEquipo: true },
    });
    assert.equal(falla.tipo, 'FALLA');
    assert.equal(falla.solicitudItemOrigenId, items[0].id);
    assert.equal(falla.prioridad, 'ALTA');
    // A nombre de quien pidio la solicitud y con el mismo soporte asignado.
    assert.equal(falla.reportadoPor, e.credential.id);
    assert.equal(falla.asignadoA, e.support.id);
    assert.equal(falla.itemsEquipo.length, 1);
    assert.equal(falla.itemsEquipo[0].equipoId, e.equipoA.id);
    assert.equal(falla.itemsEquipo[0].resultado, null, 'un item de falla no lleva resultado');

    // Esta si mueve el equipo: ahi hay algo roto.
    const equipo = await prisma.equipo.findUniqueOrThrow({ where: { id: e.equipoA.id } });
    assert.equal(equipo.estadoTecnico, 'FALLA_REPORTADA');
    assert.equal(await prisma.historialEquipo.count({ where: { tenantId: e.tenant.id, equipoId: e.equipoA.id } }), 1);

    // La solicitud sigue abierta y con el equipo CON_FALLA.
    const solicitud = await prisma.ticket.findUniqueOrThrow({ where: { id: ticketId } });
    assert.equal(solicitud.estado, 'EN_REVISION');
    assert.equal((await prisma.ticketEquipoItem.findUniqueOrThrow({ where: { id: items[0].id } })).resultado, 'CON_FALLA');

    // El detalle enlaza las dos direcciones, que es lo que necesita la web.
    const detalleSolicitud = await getTicket(
      pedir(`/api/tickets/${ticketId}`, 'GET', e.supportToken),
      { params: { id: String(ticketId) } },
    );
    const vistaSolicitud = await cuerpo(detalleSolicitud);
    assert.equal(detalleSolicitud.status, 200, JSON.stringify(vistaSolicitud));
    assert.deepEqual(
      vistaSolicitud.data?.itemsEquipo?.[0].fallasDerivadas.map((derivada) => derivada.id),
      [falla.id],
    );
    const detalleFalla = await getTicket(
      pedir(`/api/tickets/${falla.id}`, 'GET', e.supportToken),
      { params: { id: String(falla.id) } },
    );
    const vistaFalla = await cuerpo(detalleFalla);
    assert.equal(detalleFalla.status, 200, JSON.stringify(vistaFalla));
    assert.equal(vistaFalla.data?.solicitudItemOrigen?.ticketId, ticketId);

    // No se abre una segunda falla sobre el mismo equipo.
    const repetida = await linkFailure(
      pedir(`/api/tickets/items/${items[0].id}/falla`, 'POST', e.supportToken, { descripcion: 'Otra vez' }),
      { params: { id: String(items[0].id) } },
    );
    assert.equal(repetida.status, 409);
    assert.equal((await cuerpo(repetida)).error?.details?.fallaTicketId, falla.id);

    // Y mientras la falla siga abierta, el resultado del equipo no se mueve.
    const cambio = await marcar(e, items[0].id, { resultado: 'APLICADO' });
    assert.equal(cambio.status, 409, JSON.stringify(await cuerpo(cambio)));
  } finally {
    await limpiar(e);
  }
});

test('solicitud.item.linkFailure: un equipo que no esta CON_FALLA no admite falla enlazada', async () => {
  const e = await crearEscenario('enlazada-409');
  try {
    const { items } = await crearSolicitud(e, { equipos: [{ equipoId: e.equipoA.id }] });

    const pendiente = await linkFailure(
      pedir(`/api/tickets/items/${items[0].id}/falla`, 'POST', e.supportToken, { descripcion: 'x' }),
      { params: { id: String(items[0].id) } },
    );
    assert.equal(pendiente.status, 409);

    await marcar(e, items[0].id, { resultado: 'APLICADO' });
    const aplicado = await linkFailure(
      pedir(`/api/tickets/items/${items[0].id}/falla`, 'POST', e.supportToken, { descripcion: 'x' }),
      { params: { id: String(items[0].id) } },
    );
    assert.equal(aplicado.status, 409);
    assert.equal((await prisma.equipo.findUniqueOrThrow({ where: { id: e.equipoA.id } })).estadoTecnico, 'OK');
  } finally {
    await limpiar(e);
  }
});

test('solicitud: ejecutarla es SOLO del soporte asignado -- ni el docente, ni un soporte ajeno, ni el admin', async () => {
  const e = await crearEscenario('ejecuta');
  try {
    const { items } = await crearSolicitud(e, {
      equipos: [{ equipoId: e.equipoA.id }], categoriaMantencionId: e.categoria.id,
    });

    // Marcar el resultado de un equipo.
    const marcarCon = [
      ['la credencial docente que la pidio', e.credentialToken],
      ['un soporte que no la tiene asignada', e.otherSupportToken],
      // El admin ve, cierra y reabre, pero no ejecuta: ejecutar es estar en la
      // sala con el equipo delante. Es la unica accion de ticket que no tiene.
      ['el admin', e.adminToken],
    ] as const;
    for (const [quien, token] of marcarCon) {
      const response = await marcar(e, items[0].id, { resultado: 'APLICADO' }, token);
      assert.equal(response.status, 403, `${quien}: esperaba 403, vino ${response.status}: ${JSON.stringify(await cuerpo(response))}`);
      const falla = await linkFailure(
        pedir(`/api/tickets/items/${items[0].id}/falla`, 'POST', token, { descripcion: 'x' }),
        { params: { id: String(items[0].id) } },
      );
      assert.equal(falla.status, 403, `${quien} abriendo falla enlazada: esperaba 403, vino ${falla.status}`);
    }
    // Ninguno de los 403 escribio nada.
    assert.equal((await prisma.ticketEquipoItem.findUniqueOrThrow({ where: { id: items[0].id } })).resultado, 'PENDIENTE');
    assert.equal(await prisma.ticket.count({ where: { tenantId: e.tenant.id, solicitudItemOrigenId: { not: null } } }), 0);
    assert.equal((await prisma.equipo.findUniqueOrThrow({ where: { id: e.equipoA.id } })).estadoTecnico, 'OK');

    // El soporte asignado si.
    const asignado = await marcar(e, items[0].id, { resultado: 'APLICADO' }, e.supportToken);
    assert.equal(asignado.status, 200, JSON.stringify(await cuerpo(asignado)));
  } finally {
    await limpiar(e);
  }
});

test('solicitud: reabrirla es del admin o del soporte asignado -- la credencial que la pidio NO', async () => {
  const e = await crearEscenario('reabre');
  try {
    const { ticketId, items } = await crearSolicitud(e, {
      equipos: [{ equipoId: e.equipoA.id }], categoriaMantencionId: e.categoria.id,
    });
    await marcar(e, items[0].id, { resultado: 'APLICADO' });

    // Cerrar es del soporte asignado y del admin.
    const cierre = await closeTicket(
      pedir(`/api/tickets/${ticketId}/close`, 'POST', e.supportToken, {}),
      { params: { id: String(ticketId) } },
    );
    assert.equal(cierre.status, 200, JSON.stringify(await cuerpo(cierre)));

    const reabrir = (token: string) => reopenTicket(
      pedir(`/api/tickets/${ticketId}/reabrir`, 'POST', token, {
        equiposSeleccionados: [items[0].id], motivo: 'Hay que repetirlo',
      }),
      { params: { id: String(ticketId) } },
    );

    // Reabrir borra el resultado de cada equipo, asi que no lo pide quien
    // encargo la solicitud. En una falla si puede (ver el test de regresion).
    const docente = await reabrir(e.credentialToken);
    assert.equal(docente.status, 403, JSON.stringify(await cuerpo(docente)));
    const ajeno = await reabrir(e.otherSupportToken);
    assert.equal(ajeno.status, 403, JSON.stringify(await cuerpo(ajeno)));
    // Los 403 no tocaron nada: sigue cerrada y aplicada.
    assert.equal((await prisma.ticket.findUniqueOrThrow({ where: { id: ticketId } })).estado, 'CERRADO');
    assert.equal((await prisma.ticketEquipoItem.findUniqueOrThrow({ where: { id: items[0].id } })).resultado, 'APLICADO');
    assert.equal(await prisma.ticketReapertura.count({ where: { tenantId: e.tenant.id } }), 0);

    // El admin si, y resetea el resultado.
    const porAdmin = await reabrir(e.adminToken);
    assert.equal(porAdmin.status, 200, JSON.stringify(await cuerpo(porAdmin)));
    const ticket = await prisma.ticket.findUniqueOrThrow({ where: { id: ticketId } });
    assert.equal(ticket.estado, 'PENDIENTE');
    assert.equal(ticket.cerradoConExcepciones, false);
    assert.equal((await prisma.ticketEquipoItem.findUniqueOrThrow({ where: { id: items[0].id } })).resultado, 'PENDIENTE');
    // Reabrir una solicitud tampoco pone nada en FALLA_REPORTADA.
    assert.equal((await prisma.equipo.findUniqueOrThrow({ where: { id: e.equipoA.id } })).estadoTecnico, 'OK');
    assert.equal(await prisma.historialEquipo.count({ where: { tenantId: e.tenant.id } }), 0);

    // Y el soporte asignado tambien: se vuelve a ejecutar, cerrar y reabrir.
    await marcar(e, items[0].id, { resultado: 'APLICADO' });
    const segundoCierre = await closeTicket(
      pedir(`/api/tickets/${ticketId}/close`, 'POST', e.supportToken, {}),
      { params: { id: String(ticketId) } },
    );
    assert.equal(segundoCierre.status, 200, JSON.stringify(await cuerpo(segundoCierre)));
    const porSoporte = await reabrir(e.supportToken);
    assert.equal(porSoporte.status, 200, JSON.stringify(await cuerpo(porSoporte)));
    assert.equal((await prisma.ticket.findUniqueOrThrow({ where: { id: ticketId } })).estado, 'PENDIENTE');
  } finally {
    await limpiar(e);
  }
});

test('regresion: una FALLA conserva sus permisos -- el admin repara y la credencial que reporto reabre', async () => {
  const e = await crearEscenario('regresion-falla');
  try {
    const creada = await createTicket(pedir('/api/tickets', 'POST', e.credentialToken, {
      tipo: 'FALLA', equipos: [{ equipoId: e.equipoA.id, descripcion: 'No prende' }],
    }));
    const payload = await cuerpo(creada);
    assert.equal(creada.status, 201, JSON.stringify(payload));
    const ticketId = Number(payload.data?.id);
    await prisma.ticket.update({
      where: { tenantId_id: { tenantId: e.tenant.id, id: ticketId } },
      data: { asignadoA: e.support.id, asignadoANombre: 'Soporte Solic', version: { increment: 1 } },
    });
    const item = await prisma.ticketEquipoItem.findFirstOrThrow({ where: { tenantId: e.tenant.id, ticketId } });

    // El admin repara una falla aunque no la tenga asignada: TICKET_REPAIR no
    // cambio, solo se le sumo SOLICITUD_EXECUTE al lado.
    const inicia = await updateItem(
      pedir(`/api/tickets/items/${item.id}`, 'PATCH', e.adminToken, { action: 'start_repair', qrCode: e.equipoA.codigoQR }),
      { params: { id: String(item.id) } },
    );
    assert.equal(inicia.status, 200, JSON.stringify(await cuerpo(inicia)));
    const resuelve = await updateItem(
      pedir(`/api/tickets/items/${item.id}`, 'PATCH', e.adminToken, { action: 'mark_resolved', notasTecnico: 'Cambie la fuente' }),
      { params: { id: String(item.id) } },
    );
    assert.equal(resuelve.status, 200, JSON.stringify(await cuerpo(resuelve)));

    const cierre = await closeTicket(
      pedir(`/api/tickets/${ticketId}/close`, 'POST', e.adminToken, { comentario: 'Reparado' }),
      { params: { id: String(ticketId) } },
    );
    assert.equal(cierre.status, 200, JSON.stringify(await cuerpo(cierre)));
    // Cerrar una falla si normaliza el equipo (eso tampoco cambio).
    assert.equal((await prisma.equipo.findUniqueOrThrow({ where: { id: e.equipoA.id } })).estadoTecnico, 'OK');

    // Y la credencial que la reporto puede pedir la reapertura: "el problema
    // persiste". Esto es lo que una solicitud NO permite.
    const reapertura = await reopenTicket(
      pedir(`/api/tickets/${ticketId}/reabrir`, 'POST', e.credentialToken, {
        equiposSeleccionados: [item.id], motivo: 'Volvio a pasar',
      }),
      { params: { id: String(ticketId) } },
    );
    assert.equal(reapertura.status, 200, JSON.stringify(await cuerpo(reapertura)));
    assert.equal((await prisma.ticket.findUniqueOrThrow({ where: { id: ticketId } })).estado, 'PENDIENTE');
    assert.equal((await prisma.equipo.findUniqueOrThrow({ where: { id: e.equipoA.id } })).estadoTecnico, 'FALLA_REPORTADA');
  } finally {
    await limpiar(e);
  }
});

test('solicitud: las acciones de reparacion de una falla no aplican, y las de solicitud no aplican a una falla', async () => {
  const e = await crearEscenario('separadas');
  try {
    const { items } = await crearSolicitud(e, { equipos: [{ equipoId: e.equipoA.id }] });

    for (const action of ['start_repair', 'mark_resolved']) {
      const response = await updateItem(
        pedir(`/api/tickets/items/${items[0].id}`, 'PATCH', e.supportToken, { action, qrCode: e.equipoA.codigoQR }),
        { params: { id: String(items[0].id) } },
      );
      assert.equal(response.status, 409, `${action}: esperaba 409, vino ${response.status}`);
    }
    assert.equal((await prisma.equipo.findUniqueOrThrow({ where: { id: e.equipoA.id } })).estadoTecnico, 'OK');

    // Al reves: un item de falla no lleva resultado.
    const falla = await createTicket(pedir('/api/tickets', 'POST', e.credentialToken, {
      tipo: 'FALLA', equipos: [{ equipoId: e.equipoB.id, descripcion: 'No prende' }],
    }));
    assert.equal(falla.status, 201);
    const itemFalla = await prisma.ticketEquipoItem.findFirstOrThrow({
      where: { tenantId: e.tenant.id, equipoId: e.equipoB.id, ticket: { tipo: 'FALLA' } },
    });
    const response = await marcar(e, itemFalla.id, { resultado: 'APLICADO' }, e.adminToken);
    assert.equal(response.status, 409, JSON.stringify(await cuerpo(response)));
  } finally {
    await limpiar(e);
  }
});

test('solicitud.cancel: cancelarla no normaliza equipos que estan ocupados por otro ticket', async () => {
  const e = await crearEscenario('cancela');
  try {
    // Una falla deja el equipo en FALLA_REPORTADA...
    const falla = await createTicket(pedir('/api/tickets', 'POST', e.credentialToken, {
      tipo: 'FALLA', equipos: [{ equipoId: e.equipoA.id, descripcion: 'No prende' }],
    }));
    assert.equal(falla.status, 201);
    assert.equal((await prisma.equipo.findUniqueOrThrow({ where: { id: e.equipoA.id } })).estadoTecnico, 'FALLA_REPORTADA');

    // ...y una solicitud sobre el mismo equipo, al cancelarse, no lo pone OK.
    const solicitud = await createTicket(pedir('/api/tickets', 'POST', e.credentialToken, {
      tipo: 'SOLICITUD', titulo: 'Instalar', descripcionGeneral: 'Instalar Office',
      equipos: [{ equipoId: e.equipoA.id }],
    }));
    assert.equal(solicitud.status, 201);
    const solicitudId = Number((await cuerpo(solicitud)).data?.id);

    const cancelada = await cancelTicket(
      pedir(`/api/tickets/${solicitudId}/cancelar`, 'PATCH', e.credentialToken, { motivo: 'Ya no hace falta' }),
      { params: { id: String(solicitudId) } },
    );
    assert.equal(cancelada.status, 200, JSON.stringify(await cuerpo(cancelada)));
    assert.equal((await prisma.ticket.findUniqueOrThrow({ where: { id: solicitudId } })).estado, 'CANCELADO');
    assert.equal(
      (await prisma.equipo.findUniqueOrThrow({ where: { id: e.equipoA.id } })).estadoTecnico,
      'FALLA_REPORTADA',
      'la falla abierta seguia ocupando el equipo',
    );
  } finally {
    await limpiar(e);
  }
});

function assertScalarContract(actual: Record<string, unknown>, record: object) {
  const expected = JSON.parse(JSON.stringify(record)) as Record<string, unknown>;
  for (const [key, value] of Object.entries(expected)) {
    assert.deepEqual(actual[key], value, `legacy field changed: ${key}`);
  }
}

function assertMutationSnapshot(data: any, ticketId: number, technical: string) {
  assert.equal(data.ticket.id, ticketId);
  assert.equal(typeof data.ticket.version, 'number');
  assert.equal(data.ticket.itemsEquipo.length, 1);
  const item = data.ticket.itemsEquipo[0];
  assert.equal(typeof item.version, 'number');
  assert.equal(typeof item.equipo.version, 'number');
  assert.equal(item.equipo.estadoTecnico, technical);
  assert.ok(Array.isArray(item.fallasDerivadas));
}

test('contrato aditivo de reparación, cierre y reapertura conserva campos previos y agrega agregados confirmados', async () => {
  const e = await crearEscenario('contrato-mutacion');
  try {
    const created = await createTicket(pedir('/api/tickets', 'POST', e.credentialToken, {
      tipo: 'FALLA',
      equipos: [{ equipoId: e.equipoA.id, tipoFallaId: e.tipoFalla.id, descripcion: 'Sin señal' }],
    }));
    assert.equal(created.status, 201);
    const { data } = await created.json();
    const ticketId = data.id as number;
    await prisma.ticket.update({
      where: { id: ticketId },
      data: { asignadoA: e.support.id, asignadoANombre: 'Soporte Solic' },
    });
    const item = await prisma.ticketEquipoItem.findFirstOrThrow({ where: { ticketId } });
    for (const [action, technical] of [
      ['start_repair', 'EN_REPARACION'], ['mark_resolved', 'REPARADO'],
    ]) {
      const response = await updateItem(pedir(`/api/tickets/items/${item.id}`, 'PATCH', e.supportToken, {
        action, qrCode: e.equipoA.codigoQR, notasTecnico: 'Conector reparado',
      }), { params: { id: String(item.id) } });
      assert.equal(response.status, 200);
      const payload = (await response.json()).data;
      assertScalarContract(payload.item, await prisma.ticketEquipoItem.findUniqueOrThrow({ where: { id: item.id } }));
      assertMutationSnapshot(payload, ticketId, technical);
      assert.equal(payload.equipo.id, e.equipoA.id);
      assert.equal(payload.equipo.estadoTecnico, technical);
    }
    const close = await closeTicket(pedir(`/api/tickets/${ticketId}/close`, 'POST', e.supportToken, {}), {
      params: { id: String(ticketId) },
    });
    assert.equal(close.status, 200);
    const closed = (await close.json()).data;
    assert.ok(Object.hasOwn(closed, 'registroMantencionId'));
    assertScalarContract(closed.ticket, await prisma.ticket.findUniqueOrThrow({ where: { id: ticketId } }));
    assertMutationSnapshot(closed, ticketId, 'OK');
    const reopen = await reopenTicket(pedir(`/api/tickets/${ticketId}/reabrir`, 'POST', e.supportToken, {
      equiposSeleccionados: [item.id], motivo: 'La señal vuelve a fallar',
    }), { params: { id: String(ticketId) } });
    assert.equal(reopen.status, 200);
    const reopened = (await reopen.json()).data;
    assertScalarContract(reopened.reopening, await prisma.ticketReapertura.findUniqueOrThrow({
      where: { id: reopened.reopening.id },
    }));
    assertScalarContract(reopened.ticket, await prisma.ticket.findUniqueOrThrow({ where: { id: ticketId } }));
    assertMutationSnapshot(reopened, ticketId, 'FALLA_REPORTADA');
  } finally {
    await limpiar(e);
  }
});

test('contrato aditivo de falla enlazada conserva falla/solicitud y devuelve ticket con equipo actualizado', async () => {
  const e = await crearEscenario('contrato-enlace');
  try {
    const { ticketId, items } = await crearSolicitud(e, { equipos: [{ equipoId: e.equipoA.id }] });
    assert.equal((await marcar(e, items[0].id, { resultado: 'CON_FALLA', detalle: 'Sin señal' })).status, 200);
    const response = await linkFailure(pedir(`/api/tickets/items/${items[0].id}/falla`, 'POST', e.supportToken, {
      descripcion: 'Sin señal al iniciar',
    }), { params: { id: String(items[0].id) } });
    assert.equal(response.status, 201);
    const data = (await response.json()).data;
    assertScalarContract(data.solicitud, await prisma.ticket.findUniqueOrThrow({ where: { id: ticketId } }));
    assertScalarContract(data.falla, await prisma.ticket.findUniqueOrThrow({ where: { id: data.falla.id } }));
    assert.equal(data.falla.itemsEquipo.length, 1);
    assertMutationSnapshot(data, ticketId, 'FALLA_REPORTADA');
    assert.equal(data.ticket.itemsEquipo[0].fallasDerivadas[0].id, data.falla.id);
    const storedFailure = await prisma.ticket.findUniqueOrThrow({ where: { id: data.falla.id } });
    const detailResponse = await getTicket(pedir(`/api/tickets/${ticketId}`, 'GET', e.supportToken), {
      params: { id: String(ticketId) },
    });
    assert.equal(detailResponse.status, 200);
    const detail = (await detailResponse.json()).data;
    for (const linked of [data.ticket.itemsEquipo[0].fallasDerivadas[0], detail.itemsEquipo[0].fallasDerivadas[0]]) {
      assert.deepEqual(linked, {
        id: storedFailure.id,
        version: storedFailure.version,
        titulo: storedFailure.titulo,
        estado: storedFailure.estado,
        fechaReporte: storedFailure.fechaReporte.toISOString(),
      });
    }
  } finally {
    await limpiar(e);
  }
});


test('GET /tickets conserva la proyección de equipo y agrega su versión real', async () => {
  const e = await crearEscenario('contrato-lista-equipo');
  try {
    const { ticketId } = await crearSolicitud(e, { equipos: [{ equipoId: e.equipoA.id }] });
    const response = await listTickets(pedir('/api/tickets', 'GET', e.supportToken));
    assert.equal(response.status, 200);
    const rows = await response.json();
    const equipo = rows.find((ticket: { id: number }) => ticket.id === ticketId).itemsEquipo[0].equipo;
    const stored = await prisma.equipo.findUniqueOrThrow({ where: { id: e.equipoA.id } });
    assert.equal(equipo.version, stored.version);
    assert.equal(equipo.estadoTecnico, stored.estadoTecnico);
    assert.equal(equipo.estadoOperativo, stored.estadoOperativo);
    assert.equal(equipo.codigoQR, stored.codigoQR);
    assert.equal(equipo.id, stored.id);
    assert.ok(Object.hasOwn(equipo, 'descripcion'));
    assert.ok(Object.hasOwn(equipo, 'tipo'));
    assert.ok(Object.hasOwn(equipo, 'marca'));
    assert.ok(Object.hasOwn(equipo, 'modelo'));
  } finally {
    await limpiar(e);
  }
});
