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
import { POST as createTicket } from '../src/app/api/tickets/route';
import { PATCH as editTicket } from '../src/app/api/tickets/[id]/editar/route';
import { PATCH as prioritizeTicket } from '../src/app/api/tickets/[id]/prioridad/route';

/**
 * Clasificación del reporte: tipo Falla/Mantención (RF039) y prioridad (RF043).
 *
 * El caso que da nombre a la suite es el primero: un ticket que quedó
 * incompatible consigo mismo tiene que poder seguir editándose. Es la
 * regresión que encontró la revisión fría.
 */

type Escenario = Awaited<ReturnType<typeof crearEscenario>>;

async function crearEscenario(etiqueta: string) {
  const suffix = `${etiqueta}-${Date.now()}-${process.pid}-${Math.floor(Math.random() * 1e6)}`;
  const tenant = await prisma.tenant.create({
    data: { status: TenantStatus.ACTIVE, slug: `clasif-${suffix}`, nombre: `Clasif ${suffix}` },
  });
  const credential = await prisma.credencialDocente.create({
    data: { tenantId: tenant.id, username: `clasif-${suffix}`, passwordHash: 'integration-not-used' },
  });
  const support = await prisma.usuario.create({
    data: {
      tenantId: tenant.id, email: `clasif-soporte-${suffix}@example.test`, nombre: 'Soporte', apellido: 'Clasif',
      rut: `CLASIF-${suffix}`, telefono: '900000000', rol: RolUsuario.SOPORTE_TECNICO, activo: true,
      accountState: UserAccountState.ACTIVE, emailVerificado: true,
      authCredential: { create: { passwordHash: 'integration-not-used' } },
    },
  });
  const laboratorio = await prisma.laboratorio.create({
    data: { tenantId: tenant.id, nombre: `Lab ${suffix}` },
  });
  await prisma.credencialDocente.update({ where: { id: credential.id }, data: { laboratorioId: laboratorio.id } });
  const tipoEquipo = await prisma.tipoEquipo.create({ data: { tenantId: tenant.id, nombre: `Tipo ${suffix}` } });
  // La credencial pertenece al laboratorio; el rol del PC no concede acceso.
  const equipoDocente = await prisma.equipo.create({
    data: {
      tenantId: tenant.id, tipoId: tipoEquipo.id, codigoQR: `CLASIF-D-${suffix}`,
      credencialDocenteId: credential.id, laboratorioId: laboratorio.id,
    },
  });
  const equipoLibre = await prisma.equipo.create({
    data: {
      tenantId: tenant.id, tipoId: tipoEquipo.id, codigoQR: `CLASIF-L-${suffix}`,
      laboratorioId: laboratorio.id, estadoTecnico: 'OK',
    },
  });
  const tipoFalla = await prisma.tipoFalla.create({
    data: { tenantId: tenant.id, nombre: `Red ${suffix}`, tipoReporte: 'FALLA' },
  });
  const tipoMantencion = await prisma.tipoFalla.create({
    data: { tenantId: tenant.id, nombre: `Mouse ${suffix}`, tipoReporte: 'MANTENCION' },
  });
  const credentialSession = await issueAccessSession({
    kind: 'DESKTOP_CREDENTIAL', id: credential.id, tenantId: tenant.id, tenantAccessEpoch: 0,
    role: 'DESKTOP_CREDENTIAL', authEpoch: credential.authEpoch, username: credential.username,
  });
  const supportSession = await issueAccessSession({
    kind: 'USER', id: support.id, tenantId: tenant.id, tenantAccessEpoch: 0,
    role: support.rol, authEpoch: support.authEpoch, email: support.email,
  });
  return {
    tenant, credential, support, laboratorio, tipoEquipo, equipoDocente, equipoLibre,
    tipoFalla, tipoMantencion,
    credentialToken: credentialSession.accessToken,
    supportToken: supportSession.accessToken,
  };
}

async function limpiar(e: Escenario) {
  await prisma.idempotencyRecord.deleteMany({ where: { principalId: { in: [e.credential.id, e.support.id] } } });
  await prisma.eventDelivery.deleteMany({ where: { event: { tenantId: e.tenant.id } } });
  await prisma.domainEvent.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.auditLog.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.historialEquipo.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.comentarioTicket.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.ticketEquipoItem.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.ticket.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.equipo.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.tipoFalla.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.tipoEquipo.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.credencialDocente.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.laboratorio.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.authCredential.deleteMany({ where: { userId: e.support.id } });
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

/** Sobre que devuelven las rutas: `data` en el camino feliz, `error` si no. */
type RespuestaApi = {
  data?: { ticket?: Record<string, unknown> & { prioridad?: string }; sinCambios?: boolean };
  error?: { code?: string; message?: string; details?: Record<string, unknown> };
};

const cuerpo = async (response: Response) => (await response.json()) as RespuestaApi;

test('ticket.edit: reenviar el tipo que el item ya tenia no falla aunque sea incompatible con el ticket', async () => {
  const e = await crearEscenario('reenvio');
  try {
    // El estado que deja la migración: ticket FALLA (default de la columna) con
    // un item cuyo tipo de falla pasó a MANTENCION.
    const ticket = await prisma.ticket.create({
      data: { tenantId: e.tenant.id, titulo: 'Titulo viejo', tipo: 'FALLA', reportadoPor: e.credential.id },
    });
    const item = await prisma.ticketEquipoItem.create({
      data: {
        tenantId: e.tenant.id, ticketId: ticket.id, equipoId: e.equipoDocente.id,
        descripcionFalla: 'Algo', tipoFallaId: e.tipoMantencion.id,
      },
    });

    // Lo que manda EditTicketModal al cambiar solo el titulo: todos los items
    // con el tipoFallaId que ya tenian.
    const response = await editTicket(
      pedir(`/api/tickets/${ticket.id}/editar`, 'PATCH', e.credentialToken, {
        titulo: 'Titulo nuevo',
        itemsEquipo: [{ id: item.id, descripcionFalla: 'Algo', tipoFallaId: e.tipoMantencion.id }],
      }),
      { params: { id: String(ticket.id) } },
    );

    assert.equal(response.status, 200, `esperaba 200, vino ${response.status}: ${JSON.stringify(await cuerpo(response))}`);
    const guardado = await prisma.ticket.findUniqueOrThrow({ where: { id: ticket.id } });
    assert.equal(guardado.titulo, 'Titulo nuevo');
    // El item conserva su tipo incompatible: no se tocó.
    const itemGuardado = await prisma.ticketEquipoItem.findUniqueOrThrow({ where: { id: item.id } });
    assert.equal(itemGuardado.tipoFallaId, e.tipoMantencion.id);
  } finally {
    await limpiar(e);
  }
});

test('ticket.edit: cambiar el tipo de un item a uno incompatible si da 400', async () => {
  const e = await crearEscenario('cambio');
  try {
    const ticket = await prisma.ticket.create({
      data: { tenantId: e.tenant.id, titulo: 'Falla', tipo: 'FALLA', reportadoPor: e.credential.id },
    });
    const item = await prisma.ticketEquipoItem.create({
      data: {
        tenantId: e.tenant.id, ticketId: ticket.id, equipoId: e.equipoDocente.id,
        descripcionFalla: 'Algo', tipoFallaId: e.tipoFalla.id,
      },
    });

    const response = await editTicket(
      pedir(`/api/tickets/${ticket.id}/editar`, 'PATCH', e.credentialToken, {
        itemsEquipo: [{ id: item.id, tipoFallaId: e.tipoMantencion.id }],
      }),
      { params: { id: String(ticket.id) } },
    );

    assert.equal(response.status, 400);
    const payload = await cuerpo(response);
    assert.deepEqual(payload.error?.details?.tiposFallaIncompatibles, [e.tipoMantencion.id]);
    // No escribió nada.
    const itemGuardado = await prisma.ticketEquipoItem.findUniqueOrThrow({ where: { id: item.id } });
    assert.equal(itemGuardado.tipoFallaId, e.tipoFalla.id);
  } finally {
    await limpiar(e);
  }
});

test('ticket.edit: agregar un equipo con un tipo incompatible da 400', async () => {
  const e = await crearEscenario('agrega');
  try {
    const ticket = await prisma.ticket.create({
      data: { tenantId: e.tenant.id, titulo: 'Falla', tipo: 'FALLA', reportadoPor: e.credential.id },
    });
    await prisma.ticketEquipoItem.create({
      data: {
        tenantId: e.tenant.id, ticketId: ticket.id, equipoId: e.equipoDocente.id,
        descripcionFalla: 'Algo', tipoFallaId: e.tipoFalla.id,
      },
    });

    const response = await editTicket(
      pedir(`/api/tickets/${ticket.id}/editar`, 'PATCH', e.credentialToken, {
        equiposAAgregar: [{ equipoId: e.equipoLibre.id, tipoFallaId: e.tipoMantencion.id, descripcionFalla: 'Otra' }],
      }),
      { params: { id: String(ticket.id) } },
    );

    assert.equal(response.status, 400);
    assert.equal(await prisma.ticketEquipoItem.count({ where: { ticketId: ticket.id } }), 1);
  } finally {
    await limpiar(e);
  }
});

test('ticket.create: el tipo es obligatorio', async () => {
  const e = await crearEscenario('sin-tipo');
  try {
    const response = await createTicket(pedir('/api/tickets', 'POST', e.credentialToken, {
      equipos: [{ equipoId: e.equipoDocente.id, tipoFallaId: e.tipoFalla.id, descripcion: 'Algo' }],
    }));
    assert.equal(response.status, 400);
    assert.equal(await prisma.ticket.count({ where: { tenantId: e.tenant.id } }), 0);
  } finally {
    await limpiar(e);
  }
});

test('ticket.create: un tipo de falla que no corresponde al tipo del reporte da 400', async () => {
  const e = await crearEscenario('incompat');
  try {
    const response = await createTicket(pedir('/api/tickets', 'POST', e.credentialToken, {
      tipo: 'MANTENCION',
      equipos: [{ equipoId: e.equipoDocente.id, tipoFallaId: e.tipoFalla.id, descripcion: 'Algo' }],
    }));
    assert.equal(response.status, 400);
    const payload = await cuerpo(response);
    assert.deepEqual(payload.error?.details?.tiposFallaIncompatibles, [e.tipoFalla.id]);
    assert.equal(await prisma.ticket.count({ where: { tenantId: e.tenant.id } }), 0);
  } finally {
    await limpiar(e);
  }
});

test('ticket.create: guarda el tipo recibido y la prioridad por defecto es MEDIA', async () => {
  const e = await crearEscenario('crea-ok');
  try {
    const response = await createTicket(pedir('/api/tickets', 'POST', e.credentialToken, {
      tipo: 'MANTENCION',
      equipos: [{ equipoId: e.equipoDocente.id, tipoFallaId: e.tipoMantencion.id, descripcion: 'Mouse malo' }],
    }));
    assert.equal(response.status, 201, `esperaba 201, vino ${response.status}: ${JSON.stringify(await cuerpo(response))}`);
    const ticket = await prisma.ticket.findFirstOrThrow({ where: { tenantId: e.tenant.id } });
    assert.equal(ticket.tipo, 'MANTENCION');
    assert.equal(ticket.prioridad, 'MEDIA');
  } finally {
    await limpiar(e);
  }
});

test('ticket.create: respeta la prioridad elegida', async () => {
  const e = await crearEscenario('crea-alta');
  try {
    const response = await createTicket(pedir('/api/tickets', 'POST', e.credentialToken, {
      tipo: 'FALLA', prioridad: 'ALTA',
      equipos: [{ equipoId: e.equipoDocente.id, tipoFallaId: e.tipoFalla.id, descripcion: 'Sin red' }],
    }));
    assert.equal(response.status, 201);
    const ticket = await prisma.ticket.findFirstOrThrow({ where: { tenantId: e.tenant.id } });
    assert.equal(ticket.tipo, 'FALLA');
    assert.equal(ticket.prioridad, 'ALTA');
  } finally {
    await limpiar(e);
  }
});

test('ticket.prioridad: el cambio y el no-op devuelven la misma forma', async () => {
  const e = await crearEscenario('prioridad');
  try {
    const ticket = await prisma.ticket.create({
      data: { tenantId: e.tenant.id, titulo: 'Repriorizar', tipo: 'FALLA', prioridad: 'MEDIA', asignadoA: e.support.id },
    });

    const cambio = await prioritizeTicket(
      pedir(`/api/tickets/${ticket.id}/prioridad`, 'PATCH', e.supportToken, { prioridad: 'ALTA' }),
      { params: { id: String(ticket.id) } },
    );
    // El cuerpo se lee una sola vez: un Response no se puede leer dos veces.
    const payloadCambio = await cuerpo(cambio);
    assert.equal(cambio.status, 200, `esperaba 200, vino ${cambio.status}: ${JSON.stringify(payloadCambio)}`);
    const cuerpoCambio = payloadCambio.data ?? {};
    assert.equal(cuerpoCambio.sinCambios, false);
    assert.equal(cuerpoCambio.ticket?.prioridad, 'ALTA');

    const noOp = await prioritizeTicket(
      pedir(`/api/tickets/${ticket.id}/prioridad`, 'PATCH', e.supportToken, { prioridad: 'ALTA' }),
      { params: { id: String(ticket.id) } },
    );
    const payloadNoOp = await cuerpo(noOp);
    assert.equal(noOp.status, 200, `esperaba 200, vino ${noOp.status}: ${JSON.stringify(payloadNoOp)}`);
    const cuerpoNoOp = payloadNoOp.data ?? {};
    assert.equal(cuerpoNoOp.sinCambios, true);
    assert.equal(cuerpoNoOp.ticket?.prioridad, 'ALTA');

    // La forma del ticket es la misma en los dos caminos (hallazgo 4).
    assert.deepEqual(Object.keys(cuerpoCambio.ticket ?? {}).sort(), Object.keys(cuerpoNoOp.ticket ?? {}).sort());

    // Quedó auditado con el antes/después y emitió un solo TicketChanged.
    const audit = await prisma.auditLog.findFirstOrThrow({
      where: { tenantId: e.tenant.id, entidad: 'Ticket', entidadId: String(ticket.id) },
    });
    assert.match(audit.descripcion, /MEDIA -> ALTA/);
    const eventos = await prisma.domainEvent.findMany({
      where: { tenantId: e.tenant.id, aggregateType: 'TICKET', aggregateId: String(ticket.id) },
    });
    assert.equal(eventos.length, 1);
    assert.deepEqual(eventos[0].changeKinds, ['updated']);
    // Sin el queryKey del detalle, la página del ticket deja de refrescarse
    // sola y no es algo que se note en una prueba manual. La columna es Json,
    // así que se lee como tal antes de buscar dentro.
    const queryKeys = eventos[0].queryKeys as unknown as string[];
    assert.ok(
      Array.isArray(queryKeys) && queryKeys.includes(`tenant:${e.tenant.id}:tickets:detail:${ticket.id}`),
      `faltó el queryKey del detalle: ${JSON.stringify(eventos[0].queryKeys)}`,
    );
  } finally {
    await limpiar(e);
  }
});

test('ticket.prioridad: una credencial docente no puede repriorizar', async () => {
  const e = await crearEscenario('prioridad-403');
  try {
    const ticket = await prisma.ticket.create({
      data: { tenantId: e.tenant.id, titulo: 'Ajeno', tipo: 'FALLA', prioridad: 'MEDIA', reportadoPor: e.credential.id },
    });
    const response = await prioritizeTicket(
      pedir(`/api/tickets/${ticket.id}/prioridad`, 'PATCH', e.credentialToken, { prioridad: 'ALTA' }),
      { params: { id: String(ticket.id) } },
    );
    assert.equal(response.status, 403);
    const guardado = await prisma.ticket.findUniqueOrThrow({ where: { id: ticket.id } });
    assert.equal(guardado.prioridad, 'MEDIA');
  } finally {
    await limpiar(e);
  }
});

test('ticket.edit: un tipoFallaId presente pero malformado da 400, no un 500 por FK', async () => {
  const e = await crearEscenario('malformado');
  try {
    const ticket = await prisma.ticket.create({
      data: { tenantId: e.tenant.id, titulo: 'Falla', tipo: 'FALLA', reportadoPor: e.credential.id },
    });
    const item = await prisma.ticketEquipoItem.create({
      data: {
        tenantId: e.tenant.id, ticketId: ticket.id, equipoId: e.equipoDocente.id,
        descripcionFalla: 'Algo', tipoFallaId: e.tipoFalla.id,
      },
    });

    // `0` y los negativos se saltaban la comprobación de existencia y llegaban
    // a la FK, que salía como 500. Un decimal o un string tampoco son un id.
    for (const malformado of [0, -5, 1.5, 'abc', {}]) {
      const response = await editTicket(
        pedir(`/api/tickets/${ticket.id}/editar`, 'PATCH', e.credentialToken, {
          itemsEquipo: [{ id: item.id, tipoFallaId: malformado }],
        }),
        { params: { id: String(ticket.id) } },
      );
      assert.equal(
        response.status, 400,
        `tipoFallaId ${JSON.stringify(malformado)}: esperaba 400, vino ${response.status}`,
      );
    }

    // Nada se escribió en ninguno de los intentos.
    const itemGuardado = await prisma.ticketEquipoItem.findUniqueOrThrow({ where: { id: item.id } });
    assert.equal(itemGuardado.tipoFallaId, e.tipoFalla.id);
  } finally {
    await limpiar(e);
  }
});

test('ticket.edit: quitar el tipo de un item con null sigue funcionando', async () => {
  const e = await crearEscenario('quita-tipo');
  try {
    const ticket = await prisma.ticket.create({
      data: { tenantId: e.tenant.id, titulo: 'Falla', tipo: 'FALLA', reportadoPor: e.credential.id },
    });
    const item = await prisma.ticketEquipoItem.create({
      data: {
        tenantId: e.tenant.id, ticketId: ticket.id, equipoId: e.equipoDocente.id,
        descripcionFalla: 'Algo', tipoFallaId: e.tipoFalla.id,
      },
    });

    const response = await editTicket(
      pedir(`/api/tickets/${ticket.id}/editar`, 'PATCH', e.credentialToken, {
        itemsEquipo: [{ id: item.id, tipoFallaId: null }],
      }),
      { params: { id: String(ticket.id) } },
    );

    assert.equal(response.status, 200, `esperaba 200, vino ${response.status}`);
    const itemGuardado = await prisma.ticketEquipoItem.findUniqueOrThrow({ where: { id: item.id } });
    assert.equal(itemGuardado.tipoFallaId, null);
  } finally {
    await limpiar(e);
  }
});

test('ticket.create / ticket.prioridad: un enum fuera de rango da 400', async () => {
  const e = await crearEscenario('enum');
  try {
    const tipoInvalido = await createTicket(pedir('/api/tickets', 'POST', e.credentialToken, {
      tipo: 'URGENTE',
      equipos: [{ equipoId: e.equipoDocente.id, tipoFallaId: e.tipoFalla.id, descripcion: 'Algo' }],
    }));
    assert.equal(tipoInvalido.status, 400);

    const prioridadInvalida = await createTicket(pedir('/api/tickets', 'POST', e.credentialToken, {
      tipo: 'FALLA', prioridad: 'URGENTISIMA',
      equipos: [{ equipoId: e.equipoDocente.id, tipoFallaId: e.tipoFalla.id, descripcion: 'Algo' }],
    }));
    assert.equal(prioridadInvalida.status, 400);
    assert.equal(await prisma.ticket.count({ where: { tenantId: e.tenant.id } }), 0);

    const ticket = await prisma.ticket.create({
      data: { tenantId: e.tenant.id, titulo: 'Enum', tipo: 'FALLA', prioridad: 'MEDIA', asignadoA: e.support.id },
    });
    for (const prioridad of ['URGENTE', 'baja', 123, null]) {
      const response = await prioritizeTicket(
        pedir(`/api/tickets/${ticket.id}/prioridad`, 'PATCH', e.supportToken, { prioridad }),
        { params: { id: String(ticket.id) } },
      );
      assert.equal(
        response.status, 400,
        `prioridad ${JSON.stringify(prioridad)}: esperaba 400, vino ${response.status}`,
      );
    }
    const guardado = await prisma.ticket.findUniqueOrThrow({ where: { id: ticket.id } });
    assert.equal(guardado.prioridad, 'MEDIA');
  } finally {
    await limpiar(e);
  }
});

test('ticket.prioridad: un ticket de otro tenant es 404 y no emite eventos', async () => {
  const propio = await crearEscenario('prio-propio');
  const ajeno = await crearEscenario('prio-ajeno');
  try {
    // El ticket vive en el otro tenant; el soporte autenticado es del primero.
    const ticketAjeno = await prisma.ticket.create({
      data: { tenantId: ajeno.tenant.id, titulo: 'Ajeno', tipo: 'FALLA', prioridad: 'MEDIA', asignadoA: ajeno.support.id },
    });

    const response = await prioritizeTicket(
      pedir(`/api/tickets/${ticketAjeno.id}/prioridad`, 'PATCH', propio.supportToken, { prioridad: 'ALTA' }),
      { params: { id: String(ticketAjeno.id) } },
    );

    // Un recurso de otro tenant es indistinguible de uno que no existe.
    assert.equal(response.status, 404);
    const guardado = await prisma.ticket.findUniqueOrThrow({ where: { id: ticketAjeno.id } });
    assert.equal(guardado.prioridad, 'MEDIA');
    assert.equal(await prisma.domainEvent.count({ where: { tenantId: ajeno.tenant.id } }), 0);
    assert.equal(await prisma.domainEvent.count({ where: { tenantId: propio.tenant.id } }), 0);
  } finally {
    await limpiar(ajeno);
    await limpiar(propio);
  }
});

test('ticket.prioridad: un ticket cerrado no se repriioriza', async () => {
  const e = await crearEscenario('prioridad-409');
  try {
    const ticket = await prisma.ticket.create({
      data: { tenantId: e.tenant.id, titulo: 'Cerrado', tipo: 'FALLA', prioridad: 'MEDIA', estado: 'CERRADO', asignadoA: e.support.id },
    });
    const response = await prioritizeTicket(
      pedir(`/api/tickets/${ticket.id}/prioridad`, 'PATCH', e.supportToken, { prioridad: 'ALTA' }),
      { params: { id: String(ticket.id) } },
    );
    assert.equal(response.status, 409);
  } finally {
    await limpiar(e);
  }
});
