import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { config as loadEnv } from 'dotenv';

// Misma convención que las otras suites de integración: carga explícita del
// entorno, nunca pisa el DATABASE_URL del arnés de Postgres efímero.
const testDir = path.dirname(fileURLToPath(import.meta.url));
loadEnv({ path: path.resolve(testDir, '../.env.local') });
loadEnv({ path: path.resolve(testDir, '../.env') });

import { RolUsuario, TenantStatus, UserAccountState } from '@prisma/client';
import { NextRequest } from 'next/server';
import { issueAccessSession } from '../src/lib/auth/session';
import { prisma } from '../src/lib/prisma';
import { POST as createTicket } from '../src/app/api/tickets/route';

/**
 * Ticket "reporte-equipo-con-ticket": reportar sobre un equipo que ya tiene
 * un ticket activo da un 409 EQUIPO_CON_TICKET_ACTIVO estructurado (no el
 * CONFLICT genérico) con el detalle de qué ticket choca en cada equipo, para
 * que el escritorio pueda ofrecer editar ese ticket en vez de crear otro.
 */

type Escenario = Awaited<ReturnType<typeof crearEscenario>>;

async function crearEscenario(etiqueta: string) {
  const suffix = `${etiqueta}-${Date.now()}-${process.pid}-${Math.floor(Math.random() * 1e6)}`;
  const tenant = await prisma.tenant.create({
    data: { status: TenantStatus.ACTIVE, slug: `conflicto-${suffix}`, nombre: `Conflicto ${suffix}` },
  });
  const credential = await prisma.credencialDocente.create({
    data: { tenantId: tenant.id, username: `conflicto-${suffix}`, passwordHash: 'integration-not-used' },
  });
  const support = await prisma.usuario.create({
    data: {
      tenantId: tenant.id, email: `conflicto-soporte-${suffix}@example.test`, nombre: 'Soporte', apellido: 'Conflicto',
      rut: `CONFLICTO-${suffix}`, telefono: '900000000', rol: RolUsuario.SOPORTE_TECNICO, activo: true,
      accountState: UserAccountState.ACTIVE, emailVerificado: true,
      authCredential: { create: { passwordHash: 'integration-not-used' } },
    },
  });
  const laboratorio = await prisma.laboratorio.create({
    data: { tenantId: tenant.id, nombre: `Lab ${suffix}` },
  });
  await prisma.credencialDocente.update({ where: { id: credential.id }, data: { laboratorioId: laboratorio.id } });
  const tipoEquipo = await prisma.tipoEquipo.create({ data: { tenantId: tenant.id, nombre: `Tipo ${suffix}` } });
  // El equipo que porta la credencial define el espacio desde el que el
  // docente puede reportar (igual que en ticket-clasificacion-integration).
  const equipoDocente = await prisma.equipo.create({
    data: {
      tenantId: tenant.id, tipoId: tipoEquipo.id, codigoQR: `CONFLICTO-D-${suffix}`,
      credencialDocenteId: credential.id, laboratorioId: laboratorio.id,
    },
  });
  // Dos equipos mas en el mismo espacio: uno quedara con ticket activo, el
  // otro queda libre para probar que el conflicto no se filtra a equipos sin
  // choque.
  const equipoConTicket = await prisma.equipo.create({
    data: {
      tenantId: tenant.id, tipoId: tipoEquipo.id, codigoQR: `CONFLICTO-A-${suffix}`,
      laboratorioId: laboratorio.id, estadoTecnico: 'OK',
    },
  });
  const equipoLibre = await prisma.equipo.create({
    data: {
      tenantId: tenant.id, tipoId: tipoEquipo.id, codigoQR: `CONFLICTO-B-${suffix}`,
      laboratorioId: laboratorio.id, estadoTecnico: 'OK',
    },
  });
  const credentialSession = await issueAccessSession({
    kind: 'DESKTOP_CREDENTIAL', id: credential.id, tenantId: tenant.id, tenantAccessEpoch: 0,
    role: 'DESKTOP_CREDENTIAL', authEpoch: credential.authEpoch, username: credential.username,
  });
  return {
    tenant, credential, support, laboratorio, tipoEquipo,
    equipoDocente, equipoConTicket, equipoLibre,
    credentialToken: credentialSession.accessToken,
  };
}

async function limpiar(e: Escenario) {
  await prisma.idempotencyRecord.deleteMany({ where: { principalId: e.credential.id } });
  await prisma.eventDelivery.deleteMany({ where: { event: { tenantId: e.tenant.id } } });
  await prisma.domainEvent.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.auditLog.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.historialEquipo.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.comentarioTicket.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.ticketEquipoItem.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.ticket.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.equipo.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.tipoEquipo.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.credencialDocente.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.laboratorio.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.authCredential.deleteMany({ where: { userId: e.support.id } });
  await prisma.usuario.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.tenant.delete({ where: { id: e.tenant.id } });
}

const pedir = (url: string, token: string, body: unknown) =>
  new NextRequest(`http://localhost${url}`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
      'idempotency-key': randomUUID(),
    },
    body: JSON.stringify(body),
  });

type RespuestaApi = {
  data?: { id?: number };
  error?: {
    code?: string;
    message?: string;
    details?: { equipos?: Array<{ equipoId: number; equipoNombre: string; ticketId: number; estado: string; editable: boolean }> };
  };
};

const cuerpo = async (response: Response) => (await response.json()) as RespuestaApi;

test('reportar sobre un equipo con ticket activo da 409 EQUIPO_CON_TICKET_ACTIVO con el detalle del choque, no crea nada', async () => {
  const e = await crearEscenario('base');
  try {
    const ticketPrevio = await prisma.ticket.create({
      data: {
        tenantId: e.tenant.id, titulo: 'Ya reportado', tipo: 'FALLA', estado: 'PENDIENTE',
        reportadoPor: e.credential.id,
      },
    });
    await prisma.ticketEquipoItem.create({
      data: { tenantId: e.tenant.id, ticketId: ticketPrevio.id, equipoId: e.equipoConTicket.id, descripcionFalla: 'Algo' },
    });

    const response = await createTicket(pedir('/api/tickets', e.credentialToken, {
      equipos: [
        { equipoId: e.equipoConTicket.id, descripcion: 'De nuevo' },
        { equipoId: e.equipoLibre.id, descripcion: 'Este no choca' },
      ],
      tipo: 'FALLA',
    }));
    const payload = await cuerpo(response);

    assert.equal(response.status, 409, `esperaba 409, vino ${response.status}: ${JSON.stringify(payload)}`);
    assert.equal(payload.error?.code, 'EQUIPO_CON_TICKET_ACTIVO');
    const equipos = payload.error?.details?.equipos || [];
    // Solo el equipo que de verdad choca aparece; el libre no se lista.
    assert.equal(equipos.length, 1);
    assert.equal(equipos[0].equipoId, e.equipoConTicket.id);
    assert.equal(equipos[0].ticketId, ticketPrevio.id);
    assert.equal(equipos[0].estado, 'PENDIENTE');
    assert.equal(equipos[0].editable, true); // lo reportó la misma credencial y nadie lo tomó
    assert.match(equipos[0].equipoNombre, new RegExp(e.tipoEquipo.nombre));

    // No se creó ningún ticket nuevo ni se tocó el existente.
    assert.equal(await prisma.ticket.count({ where: { tenantId: e.tenant.id } }), 1);
    const sinCambios = await prisma.ticket.findUniqueOrThrow({ where: { id: ticketPrevio.id } });
    assert.equal(sinCambios.version, 1);
  } finally {
    await limpiar(e);
  }
});

test('ticket activo pero ya asignado a soporte: el conflicto llega con editable=false', async () => {
  const e = await crearEscenario('asignado');
  try {
    const ticketPrevio = await prisma.ticket.create({
      data: {
        tenantId: e.tenant.id, titulo: 'Tomado por soporte', tipo: 'FALLA', estado: 'EN_REVISION',
        reportadoPor: e.credential.id, asignadoA: e.support.id, asignadoANombre: 'Soporte Conflicto',
      },
    });
    await prisma.ticketEquipoItem.create({
      data: { tenantId: e.tenant.id, ticketId: ticketPrevio.id, equipoId: e.equipoConTicket.id, descripcionFalla: 'Algo' },
    });

    const response = await createTicket(pedir('/api/tickets', e.credentialToken, {
      equipos: [{ equipoId: e.equipoConTicket.id, descripcion: 'De nuevo' }],
      tipo: 'FALLA',
    }));
    const payload = await cuerpo(response);

    assert.equal(response.status, 409);
    const equipos = payload.error?.details?.equipos || [];
    assert.equal(equipos.length, 1);
    assert.equal(equipos[0].ticketId, ticketPrevio.id);
    assert.equal(equipos[0].estado, 'EN_REVISION');
    assert.equal(equipos[0].editable, false); // soporte ya lo tomó
  } finally {
    await limpiar(e);
  }
});

test('un ticket CERRADO sobre el equipo no bloquea un reporte nuevo', async () => {
  const e = await crearEscenario('cerrado');
  try {
    const ticketCerrado = await prisma.ticket.create({
      data: {
        tenantId: e.tenant.id, titulo: 'Ya resuelto', tipo: 'FALLA', estado: 'CERRADO',
        reportadoPor: e.credential.id,
      },
    });
    await prisma.ticketEquipoItem.create({
      data: { tenantId: e.tenant.id, ticketId: ticketCerrado.id, equipoId: e.equipoConTicket.id, descripcionFalla: 'Algo' },
    });

    const response = await createTicket(pedir('/api/tickets', e.credentialToken, {
      equipos: [{ equipoId: e.equipoConTicket.id, descripcion: 'Nueva falla' }],
      tipo: 'FALLA',
    }));

    assert.equal(response.status, 201, `esperaba 201, vino ${response.status}: ${JSON.stringify(await cuerpo(response))}`);
  } finally {
    await limpiar(e);
  }
});

test('no filtra conflictos de equipos fuera del espacio de la credencial: siguen dando 403, nunca el 409', async () => {
  const e = await crearEscenario('ajeno');
  try {
    // Equipo en OTRO laboratorio, con un ticket activo propio: si la
    // credencial intentara reportarlo junto a uno de su espacio, el pedido
    // entero debe rechazarse con 403 antes de llegar a armar el detalle del
    // conflicto (no puede aparecer un ticket ajeno en los `details`).
    const otroLab = await prisma.laboratorio.create({ data: { tenantId: e.tenant.id, nombre: 'Otro lab' } });
    const equipoAjeno = await prisma.equipo.create({
      data: { tenantId: e.tenant.id, tipoId: e.tipoEquipo.id, laboratorioId: otroLab.id, estadoTecnico: 'OK' },
    });
    const ticketAjeno = await prisma.ticket.create({
      data: { tenantId: e.tenant.id, titulo: 'De otro espacio', tipo: 'FALLA', estado: 'PENDIENTE' },
    });
    await prisma.ticketEquipoItem.create({
      data: { tenantId: e.tenant.id, ticketId: ticketAjeno.id, equipoId: equipoAjeno.id, descripcionFalla: 'Algo' },
    });

    const response = await createTicket(pedir('/api/tickets', e.credentialToken, {
      equipos: [{ equipoId: equipoAjeno.id, descripcion: 'Intento' }],
      tipo: 'FALLA',
    }));
    const payload = await cuerpo(response);

    assert.equal(response.status, 403, `esperaba 403, vino ${response.status}: ${JSON.stringify(payload)}`);
    assert.notEqual(payload.error?.code, 'EQUIPO_CON_TICKET_ACTIVO');
  } finally {
    await limpiar(e);
  }
});
