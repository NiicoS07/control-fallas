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
import { POST as startRepair } from '../src/app/api/tickets/[id]/start-repair/route';

/**
 * Ticket "mejoras-movil-flutter", punto 3: cuando el QR escaneado no es de
 * ningún equipo del ticket, el 404 dice QUÉ equipo es -- siempre que sea de
 * la misma institución. El técnico está en la sala con el equipo delante, y
 * "no es" sin decir cuál es no le sirve de nada.
 *
 * Lo que se contrata acá:
 * - equipo de la institución fuera del ticket: 404 con `details.equipo`
 *   (id, tipo, ubicación y posición en el plano);
 * - código inexistente: 404 con un mensaje que lo dice y SIN `details`;
 * - equipo de OTRA institución: indistinguible del inexistente (mismo
 *   mensaje, sin `details`): nada de otra institución sale en la respuesta.
 */

type Escenario = Awaited<ReturnType<typeof crearEscenario>>;

async function crearEscenario(etiqueta: string) {
  const suffix = `${etiqueta}-${Date.now()}-${process.pid}-${Math.floor(Math.random() * 1e6)}`;
  const tenant = await prisma.tenant.create({
    data: { status: TenantStatus.ACTIVE, slug: `ajeno-${suffix}`, nombre: `Ajeno ${suffix}` },
  });
  const support = await prisma.usuario.create({
    data: {
      tenantId: tenant.id, email: `ajeno-soporte-${suffix}@example.test`, nombre: 'Soporte', apellido: 'Ajeno',
      rut: `AJENO-${suffix}`, telefono: '900000000', rol: RolUsuario.SOPORTE_TECNICO, activo: true,
      accountState: UserAccountState.ACTIVE, emailVerificado: true,
      authCredential: { create: { passwordHash: 'integration-not-used' } },
    },
  });
  const tipoEquipo = await prisma.tipoEquipo.create({
    data: { tenantId: tenant.id, nombre: `Computador ${suffix}` },
  });
  // El equipo del ticket vive en el laboratorio del ticket; el otro, en un
  // laboratorio distinto de la MISMA institución y con plano, para que el
  // detalle pueda traer su posición.
  const laboratorio = await prisma.laboratorio.create({
    data: { tenantId: tenant.id, nombre: `Lab ticket ${suffix}` },
  });
  const otroLab = await prisma.laboratorio.create({
    data: { tenantId: tenant.id, nombre: `Lab vecino ${suffix}`, numero: '204' },
  });
  const equipoDelTicket = await prisma.equipo.create({
    data: {
      tenantId: tenant.id, tipoId: tipoEquipo.id, codigoQR: `AJENO-TICKET-${suffix}`,
      laboratorioId: laboratorio.id, estadoTecnico: 'FALLA_REPORTADA',
    },
  });
  const equipoVecino = await prisma.equipo.create({
    data: {
      tenantId: tenant.id, tipoId: tipoEquipo.id, codigoQR: `AJENO-VECINO-${suffix}`,
      laboratorioId: otroLab.id, estadoTecnico: 'OK',
    },
  });
  // Plano del laboratorio vecino: el equipo queda en la fila 2, puesto 3.
  await prisma.laboratorio.update({
    where: { tenantId_id: { tenantId: tenant.id, id: otroLab.id } },
    data: {
      layoutJson: [
        [{ id: 's-0-0', x: 0, y: 0, type: 'PASILLO' }],
        [
          { id: 's-0-1', x: 0, y: 1, type: 'ESTUDIANTE' },
          { id: 's-2-1', x: 2, y: 1, type: 'ESTUDIANTE', equipoId: equipoVecino.id },
        ],
      ],
    },
  });
  const ticket = await prisma.ticket.create({
    data: {
      tenantId: tenant.id, titulo: `Falla ${suffix}`, tipo: 'FALLA', estado: 'PENDIENTE',
      laboratorioId: laboratorio.id, asignadoA: support.id, asignadoANombre: 'Soporte Ajeno',
    },
  });
  await prisma.ticketEquipoItem.create({
    data: { tenantId: tenant.id, ticketId: ticket.id, equipoId: equipoDelTicket.id, descripcionFalla: 'No enciende' },
  });
  const sesion = await issueAccessSession({
    kind: 'USER', id: support.id, tenantId: tenant.id, tenantAccessEpoch: 0,
    role: support.rol, authEpoch: support.authEpoch, email: support.email,
  });
  return {
    tenant, support, tipoEquipo, laboratorio, otroLab,
    equipoDelTicket, equipoVecino, ticket,
    supportToken: sesion.accessToken,
  };
}

async function limpiar(e: Escenario) {
  await prisma.idempotencyRecord.deleteMany({ where: { principalId: e.support.id } });
  await prisma.eventDelivery.deleteMany({ where: { event: { tenantId: e.tenant.id } } });
  await prisma.domainEvent.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.auditLog.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.historialEquipo.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.comentarioTicket.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.ticketEquipoItem.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.ticket.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.equipo.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.tipoEquipo.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.laboratorio.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.authCredential.deleteMany({ where: { userId: e.support.id } });
  await prisma.usuario.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.tenant.delete({ where: { id: e.tenant.id } });
}

const pedir = (ticketId: number, token: string, qrCode: unknown) =>
  new NextRequest(`http://localhost/api/tickets/${ticketId}/start-repair`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
      'idempotency-key': randomUUID(),
    },
    body: JSON.stringify({ qrCode }),
  });

type DetalleEquipo = {
  id?: number;
  tipo?: string | null;
  laboratorio?: { id: number; nombre: string } | null;
  aula?: { id: number; nombre: string } | null;
  posicion?: string | null;
};

type RespuestaApi = {
  data?: unknown;
  error?: { code?: string; message?: string; details?: { equipo?: DetalleEquipo } };
};

const llamar = async (ticketId: number, token: string, qrCode: unknown) => {
  const response = await startRepair(pedir(ticketId, token, qrCode), {
    params: { id: String(ticketId) },
  });
  return { response, payload: (await response.json()) as RespuestaApi };
};

test('el QR de un equipo de la institucion que no esta en el ticket: 404 con el detalle de que equipo es', async () => {
  const e = await crearEscenario('vecino');
  try {
    const { response, payload } = await llamar(e.ticket.id, e.supportToken, e.equipoVecino.codigoQR);

    assert.equal(response.status, 404, `esperaba 404, vino ${response.status}: ${JSON.stringify(payload)}`);
    assert.equal(payload.error?.code, 'NOT_FOUND');
    const equipo = payload.error?.details?.equipo;
    assert.ok(equipo, `esperaba details.equipo: ${JSON.stringify(payload)}`);
    assert.equal(equipo.id, e.equipoVecino.id);
    assert.equal(equipo.tipo, e.tipoEquipo.nombre);
    assert.equal(equipo.laboratorio?.id, e.otroLab.id);
    assert.equal(equipo.laboratorio?.nombre, e.otroLab.nombre);
    assert.equal(equipo.aula, null);
    // La posición sale del plano, en lenguaje de sala y contando desde 1.
    assert.equal(equipo.posicion, 'Fila 2, puesto 3');

    // No se tocó nada: el ticket y los dos equipos quedan como estaban.
    const ticket = await prisma.ticket.findUniqueOrThrow({ where: { id: e.ticket.id } });
    assert.equal(ticket.estado, 'PENDIENTE');
    assert.equal(ticket.version, e.ticket.version);
    const vecino = await prisma.equipo.findUniqueOrThrow({ where: { id: e.equipoVecino.id } });
    assert.equal(vecino.estadoTecnico, 'OK');
    const delTicket = await prisma.equipo.findUniqueOrThrow({ where: { id: e.equipoDelTicket.id } });
    assert.equal(delTicket.estadoTecnico, 'FALLA_REPORTADA');
  } finally {
    await limpiar(e);
  }
});

test('la etiqueta del puesto manda sobre fila/puesto cuando el plano la trae', async () => {
  const e = await crearEscenario('etiqueta');
  try {
    await prisma.laboratorio.update({
      where: { tenantId_id: { tenantId: e.tenant.id, id: e.otroLab.id } },
      data: {
        layoutJson: [
          [{ id: 's-1-0', x: 1, y: 0, type: 'ESTUDIANTE', label: 'Mesa 7', equipoId: e.equipoVecino.id }],
        ],
      },
    });

    const { payload } = await llamar(e.ticket.id, e.supportToken, e.equipoVecino.codigoQR);
    assert.equal(payload.error?.details?.equipo?.posicion, 'Mesa 7');
  } finally {
    await limpiar(e);
  }
});

test('un equipo sin plano ni posicion sigue dando el detalle, con posicion null', async () => {
  const e = await crearEscenario('sin-plano');
  try {
    await prisma.laboratorio.update({
      where: { tenantId_id: { tenantId: e.tenant.id, id: e.otroLab.id } },
      data: { layoutJson: [] },
    });

    const { response, payload } = await llamar(e.ticket.id, e.supportToken, e.equipoVecino.codigoQR);
    assert.equal(response.status, 404);
    assert.equal(payload.error?.details?.equipo?.id, e.equipoVecino.id);
    assert.equal(payload.error?.details?.equipo?.posicion, null);
  } finally {
    await limpiar(e);
  }
});

test('un equipo de aula trae el aula en el detalle, no un laboratorio', async () => {
  const e = await crearEscenario('aula');
  try {
    const aula = await prisma.aula.create({
      data: {
        tenantId: e.tenant.id, nombre: `Aula ${e.tenant.slug}`,
        layoutJson: [[{ id: 'a-0-0', x: 0, y: 0, type: 'PROYECTOR', label: 'Proyector techo' }]],
      },
    });
    const proyector = await prisma.equipo.create({
      data: {
        tenantId: e.tenant.id, tipoId: e.tipoEquipo.id, codigoQR: `AJENO-AULA-${e.tenant.slug}`,
        aulaId: aula.id, estadoTecnico: 'OK',
      },
    });

    const { payload } = await llamar(e.ticket.id, e.supportToken, proyector.codigoQR);
    const equipo = payload.error?.details?.equipo;
    assert.equal(equipo?.aula?.id, aula.id);
    assert.equal(equipo?.aula?.nombre, aula.nombre);
    assert.equal(equipo?.laboratorio, null);
    // El plano del aula no tiene este equipo en ninguna celda.
    assert.equal(equipo?.posicion, null);

    await prisma.equipo.delete({ where: { id: proyector.id } });
    await prisma.aula.delete({ where: { id: aula.id } });
  } finally {
    await limpiar(e);
  }
});

test('un codigo que no existe lo dice, y no manda ningun detalle', async () => {
  const e = await crearEscenario('inexistente');
  try {
    const { response, payload } = await llamar(e.ticket.id, e.supportToken, 'EQP-NO-EXISTE-0000');

    assert.equal(response.status, 404, `esperaba 404, vino ${response.status}: ${JSON.stringify(payload)}`);
    assert.equal(payload.error?.code, 'NOT_FOUND');
    assert.equal(payload.error?.details, undefined);
    assert.match(payload.error?.message ?? '', /no corresponde a ningun equipo/i);
  } finally {
    await limpiar(e);
  }
});

test('el QR de un equipo de OTRA institucion es indistinguible de un codigo inexistente', async () => {
  const e = await crearEscenario('otro-tenant');
  const otra = await crearEscenario('la-otra');
  try {
    const { response, payload } = await llamar(
      e.ticket.id,
      e.supportToken,
      otra.equipoDelTicket.codigoQR,
    );

    assert.equal(response.status, 404);
    // Ni el equipo, ni su tipo, ni su espacio: nada de la otra institución.
    assert.equal(payload.error?.details, undefined);
    const cuerpoCrudo = JSON.stringify(payload);
    assert.ok(!cuerpoCrudo.includes(String(otra.equipoDelTicket.id)));
    assert.ok(!cuerpoCrudo.includes(otra.laboratorio.nombre));
    assert.ok(!cuerpoCrudo.includes(otra.tipoEquipo.nombre));
    // Mismo mensaje que un código inventado: la respuesta no delata que exista.
    const inventado = await llamar(e.ticket.id, e.supportToken, 'EQP-NO-EXISTE-0001');
    assert.equal(payload.error?.message, inventado.payload.error?.message);
  } finally {
    await limpiar(otra);
    await limpiar(e);
  }
});

test('el QR del equipo del ticket sigue iniciando la reparacion', async () => {
  const e = await crearEscenario('feliz');
  try {
    const { response, payload } = await llamar(e.ticket.id, e.supportToken, e.equipoDelTicket.codigoQR);

    assert.equal(response.status, 200, `esperaba 200, vino ${response.status}: ${JSON.stringify(payload)}`);
    const ticket = await prisma.ticket.findUniqueOrThrow({ where: { id: e.ticket.id } });
    assert.equal(ticket.estado, 'EN_REVISION');
    const equipo = await prisma.equipo.findUniqueOrThrow({ where: { id: e.equipoDelTicket.id } });
    assert.equal(equipo.estadoTecnico, 'EN_REPARACION');
  } finally {
    await limpiar(e);
  }
});
