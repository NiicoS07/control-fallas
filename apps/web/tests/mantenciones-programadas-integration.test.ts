import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { config as loadEnv } from "dotenv";

// Carga explícita del entorno, igual que las otras suites de integración: no
// depende de la convención de dotenv que aplique el runner, y nunca pisa el
// DATABASE_URL que pasa el arnés de Postgres efímero.
const testDir = path.dirname(fileURLToPath(import.meta.url));
loadEnv({ path: path.resolve(testDir, "../.env.local") });
loadEnv({ path: path.resolve(testDir, "../.env") });

import { RolUsuario, TenantStatus, UserAccountState } from "@prisma/client";
import { NextRequest } from "next/server";
import { issueAccessSession } from "../src/lib/auth/session";
import { prisma } from "../src/lib/prisma";
import {
  crearProgramada,
  comandoProgramada,
} from "../src/lib/api/mantencion-programada";
import { POST as reopenTicket } from "../src/app/api/tickets/[id]/reabrir/route";
import { POST as closeTicket } from "../src/app/api/tickets/[id]/close/route";
import { POST as createTicket } from "../src/app/api/tickets/route";
import { DELETE as deleteUser } from "../src/app/api/usuarios/[id]/route";
import { DELETE as deleteLab } from "../src/app/api/laboratorios/[id]/route";
import { GET as listTickets } from "../src/app/api/tickets/route";
import { POST as comentar } from "../src/app/api/tickets/[id]/comentarios/route";
import { GET as tablero } from "../src/app/api/tickets/tablero/route";
import { GET as getTicket } from "../src/app/api/tickets/[id]/route";
import { PATCH as markResult } from "../src/app/api/tickets/items/[id]/resultado/route";
import { POST as linkFailure } from "../src/app/api/tickets/items/[id]/falla/route";

/** Contratos integrados del flujo programado sobre Postgres real. */

type Escenario = Awaited<ReturnType<typeof crearEscenario>>;

async function crearEscenario(etiqueta: string) {
  const suffix = `${etiqueta}-${Date.now()}-${process.pid}-${Math.floor(Math.random() * 1e6)}`;
  const tenant = await prisma.tenant.create({
    data: {
      status: TenantStatus.ACTIVE,
      slug: `solic-${suffix}`,
      nombre: `Solic ${suffix}`,
    },
  });
  const credential = await prisma.credencialDocente.create({
    data: {
      tenantId: tenant.id,
      username: `solic-${suffix}`,
      passwordHash: "integration-not-used",
    },
  });
  const usuario = (nombre: string, rol: RolUsuario) =>
    prisma.usuario.create({
      data: {
        tenantId: tenant.id,
        email: `solic-${nombre}-${suffix}@example.test`,
        nombre,
        apellido: "Solic",
        rut: `SOLIC-${nombre}-${suffix}`,
        telefono: "900000000",
        rol,
        activo: true,
        accountState: UserAccountState.ACTIVE,
        emailVerificado: true,
        authCredential: { create: { passwordHash: "integration-not-used" } },
      },
    });
  const support = await usuario("soporte", RolUsuario.SOPORTE_TECNICO);
  const otherSupport = await usuario("ajeno", RolUsuario.SOPORTE_TECNICO);
  const admin = await usuario("admin", RolUsuario.ADMIN);
  const laboratorio = await prisma.laboratorio.create({
    data: { tenantId: tenant.id, nombre: `Lab ${suffix}` },
  });
  await prisma.credencialDocente.update({
    where: { id: credential.id },
    data: { laboratorioId: laboratorio.id },
  });
  const tipoEquipo = await prisma.tipoEquipo.create({
    data: { tenantId: tenant.id, nombre: `Tipo ${suffix}` },
  });
  const equipo = (etiquetaEquipo: string, conCredencial = false) =>
    prisma.equipo.create({
      data: {
        tenantId: tenant.id,
        tipoId: tipoEquipo.id,
        codigoQR: `SOLIC-${etiquetaEquipo}-${suffix}`,
        laboratorioId: laboratorio.id,
        estadoTecnico: "OK",
        ...(conCredencial ? { credencialDocenteId: credential.id } : {}),
      },
    });
  // La credencial pertenece al laboratorio, aunque no haya un PC docente.
  const equipoDocente = await equipo("D", true);
  const equipoA = await equipo("A");
  const equipoB = await equipo("B");
  const tipoFalla = await prisma.tipoFalla.create({
    data: {
      tenantId: tenant.id,
      nombre: `Red ${suffix}`,
      tipoReporte: "FALLA",
    },
  });
  const categoria = await prisma.categoriaMantencion.create({
    data: { tenantId: tenant.id, nombre: `Software faltante ${suffix}` },
  });
  const sesion = (usuarioLocal: {
    id: string;
    rol: RolUsuario;
    authEpoch: number;
    email: string;
  }) =>
    issueAccessSession({
      kind: "USER",
      id: usuarioLocal.id,
      tenantId: tenant.id,
      tenantAccessEpoch: 0,
      role: usuarioLocal.rol,
      authEpoch: usuarioLocal.authEpoch,
      email: usuarioLocal.email,
    });
  const credentialSession = await issueAccessSession({
    kind: "DESKTOP_CREDENTIAL",
    id: credential.id,
    tenantId: tenant.id,
    tenantAccessEpoch: 0,
    role: "DESKTOP_CREDENTIAL",
    authEpoch: credential.authEpoch,
    username: credential.username,
  });
  return {
    tenant,
    credential,
    support,
    otherSupport,
    admin,
    laboratorio,
    tipoEquipo,
    equipoDocente,
    equipoA,
    equipoB,
    tipoFalla,
    categoria,
    credentialToken: credentialSession.accessToken,
    supportToken: (await sesion(support)).accessToken,
    otherSupportToken: (await sesion(otherSupport)).accessToken,
    adminToken: (await sesion(admin)).accessToken,
  };
}

async function limpiar(e: Escenario) {
  const usuarios = [e.support.id, e.otherSupport.id, e.admin.id];
  await prisma.idempotencyRecord.deleteMany({
    where: { principalId: { in: [e.credential.id, ...usuarios] } },
  });
  await prisma.eventDelivery.deleteMany({
    where: { event: { tenantId: e.tenant.id } },
  });
  await prisma.domainEvent.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.auditLog.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.historialEquipo.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.mantencionAsignacion.deleteMany({
    where: { tenantId: e.tenant.id },
  });
  // Antes que los tickets: su FK a Ticket es compuesta y arrastra tenantId, que
  // es NOT NULL, así que un SET NULL en cascada fallaría.
  await prisma.registroMantencion.deleteMany({
    where: { tenantId: e.tenant.id },
  });
  await prisma.comentarioTicket.deleteMany({
    where: { tenantId: e.tenant.id },
  });
  await prisma.ticketReapertura.deleteMany({
    where: { tenantId: e.tenant.id },
  });
  // Las fallas derivadas apuntan con RESTRICT al item de la solicitud del que
  // salieron: se borran primero o el borrado de items queda bloqueado.
  await prisma.ticket.deleteMany({
    where: { tenantId: e.tenant.id, solicitudItemOrigenId: { not: null } },
  });
  await prisma.ticketEquipoItem.deleteMany({
    where: { tenantId: e.tenant.id },
  });
  await prisma.ticket.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.equipo.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.categoriaMantencion.deleteMany({
    where: { tenantId: e.tenant.id },
  });
  await prisma.tipoFalla.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.tipoEquipo.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.credencialDocente.deleteMany({
    where: { tenantId: e.tenant.id },
  });
  await prisma.laboratorio.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.authCredential.deleteMany({
    where: { userId: { in: usuarios } },
  });
  await prisma.pushDevice.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.usuario.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.tenant.delete({ where: { id: e.tenant.id } });
}

const pedir = (url: string, method: string, token: string, body?: unknown) =>
  new NextRequest(`http://localhost${url}`, {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
      "idempotency-key": randomUUID(),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

async function crear(
  e: Escenario,
  extra: Record<string, unknown> = {},
  token = e.adminToken,
) {
  return crearProgramada(
    pedir("/api/mantenciones-programadas", "POST", token, {
      laboratorioId: e.laboratorio.id,
      categoriaMantencionId: e.categoria.id,
      periodo: "2027-1",
      descripcion: "Mantención semestral",
      ...extra,
    }),
  );
}
async function creada(e: Escenario, extra: Record<string, unknown> = {}) {
  const response = await crear(e, extra);
  const b = await response.json();
  assert.equal(response.status, 201, JSON.stringify(b));
  return b.data.ticket;
}
const comando = (
  id: number,
  accion: "tomar" | "dejar" | "cerrar" | "cancelar" | "editar",
  token: string,
  body = {},
) =>
  comandoProgramada(
    pedir(`/api/mantenciones-programadas/${id}/${accion}`, "POST", token, body),
    String(id),
    accion,
  );
const marcar = (id: number, token: string, body: object) =>
  markResult(
    pedir(`/api/tickets/items/${id}/resultado`, "PATCH", token, body),
    { params: { id: String(id) } },
  );

test("solo admin crea; credencial no crea mantención por ruta antigua; aislamiento de laboratorio/categoría", async () => {
  const e = await crearEscenario("programada-permisos");
  const otro = await crearEscenario("programada-otro");
  try {
    assert.equal((await crear(e, {}, e.supportToken)).status, 403);
    assert.equal((await crear(e, {}, e.credentialToken)).status, 403);
    assert.equal(
      (
        await createTicket(
          pedir("/api/tickets", "POST", e.credentialToken, {
            tipo: "MANTENCION",
          }),
        )
      ).status,
      400,
    );
    assert.equal(
      (await crear(e, { laboratorioId: otro.laboratorio.id })).status,
      404,
    );
    assert.equal(
      (await crear(e, { categoriaMantencionId: otro.categoria.id })).status,
      404,
    );
    const t = await creada(e);
    assert.equal(t.itemsEquipo.length, 3);
    assert.equal(t.asignadoA, null);
    assert.equal(t.periodo, "2027-1");
    assert.equal((await comando(t.id, "tomar", otro.supportToken)).status, 404);
    assert.equal(
      await prisma.ticket.count({ where: { tenantId: e.tenant.id } }),
      1,
    );
  } finally {
    await limpiar(e);
    await limpiar(otro);
  }
});

test("varios soportes toman concurrentemente, dejan sin borrar progreso; chat para admin/participantes", async () => {
  const e = await crearEscenario("programada-asignar");
  try {
    const t = await creada(e);
    const results = await Promise.all([
      comando(t.id, "tomar", e.supportToken),
      comando(t.id, "tomar", e.otherSupportToken),
    ]);
    assert.deepEqual(
      results.map((r) => r.status),
      [200, 200],
    );
    assert.equal(
      await prisma.mantencionAsignacion.count({ where: { ticketId: t.id } }),
      2,
    );
    assert.equal((await comando(t.id, "tomar", e.supportToken)).status, 200);
    assert.equal((await comando(t.id, "tomar", e.adminToken)).status, 403);
    assert.equal((await comando(t.id, "dejar", e.supportToken)).status, 200);
    assert.equal(
      await prisma.mantencionAsignacion.count({ where: { ticketId: t.id } }),
      1,
    );
    assert.equal(
      (
        await marcar(t.itemsEquipo[0].id, e.supportToken, {
          resultado: "APLICADO",
          version: 1,
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await getTicket(pedir(`/api/tickets/${t.id}`, "GET", e.supportToken), {
          params: { id: String(t.id) },
        })
      ).status,
      200,
    );
  } finally {
    await limpiar(e);
  }
});

test("CAS por equipo: gana el primero, 409 nombra al autor; auto cierre y bitácora exactamente una vez", async () => {
  const e = await crearEscenario("programada-resultados");
  try {
    const t = await creada(e, {
      alcanceEspacioCompleto: false,
      equipoIds: [e.equipoA.id, e.equipoB.id],
    });
    await comando(t.id, "tomar", e.supportToken);
    await comando(t.id, "tomar", e.otherSupportToken);
    const item = t.itemsEquipo[0];
    const carreras = await Promise.all([
      marcar(item.id, e.supportToken, {
        resultado: "APLICADO",
        version: item.version,
      }),
      marcar(item.id, e.otherSupportToken, {
        resultado: "APLICADO",
        version: item.version,
      }),
    ]);
    assert.deepEqual(carreras.map((r) => r.status).sort(), [200, 409]);
    const error = await carreras.find((r) => r.status === 409)!.json();
    assert.match(error.error.message, /Ya lo marcó (soporte|ajeno) Solic/);
    const last = t.itemsEquipo[1];
    assert.equal(
      (
        await marcar(last.id, e.supportToken, {
          resultado: "APLICADO",
          version: 1,
        })
      ).status,
      200,
    );
    assert.equal(
      (await prisma.ticket.findUniqueOrThrow({ where: { id: t.id } })).estado,
      "CERRADO",
    );
    const registros = await prisma.registroMantencion.findMany({
      where: { ticketId: t.id },
    });
    assert.equal(registros.length, 1);
    assert.equal(registros[0].clase, "MANTENCION");
    assert.match(registros[0].descripcion, /2027-1/);
    assert.equal(
      (
        await marcar(last.id, e.supportToken, {
          resultado: "APLICADO",
          version: 1,
        })
      ).status,
      409,
    );
    assert.equal(
      (await prisma.equipo.findUniqueOrThrow({ where: { id: e.equipoA.id } }))
        .estadoTecnico,
      "OK",
    );
  } finally {
    await limpiar(e);
  }
});

test("admin edita/cierra anticipadamente con comentario; cancelar no pierde resultados ni anota bitácora", async () => {
  const e = await crearEscenario("programada-admin");
  try {
    let t = await creada(e);
    assert.equal(
      (await comando(t.id, "cerrar", e.adminToken, { version: t.version }))
        .status,
      400,
    );
    assert.equal(
      (await comando(t.id, "editar", e.supportToken, { version: t.version }))
        .status,
      403,
    );
    const edit = await comando(t.id, "editar", e.adminToken, {
      version: t.version,
      descripcion: "Nuevo alcance de trabajo",
      periodo: "2027-2",
      categoriaMantencionId: e.categoria.id,
    });
    assert.equal(edit.status, 200);
    t = (await edit.json()).data.ticket;
    assert.equal(
      (
        await comando(t.id, "cerrar", e.adminToken, {
          version: t.version,
          comentario: "Se continúa el siguiente semestre",
        })
      ).status,
      200,
    );
    const cerrada = await prisma.ticket.findUniqueOrThrow({
      where: { id: t.id },
    });
    assert.equal(cerrada.cerradoConExcepciones, true);
    const c = await creada(e);
    await comando(c.id, "tomar", e.supportToken);
    const actual = await prisma.ticket.findUniqueOrThrow({
      where: { id: c.id },
    });
    assert.equal(
      (
        await comando(c.id, "cancelar", e.adminToken, {
          version: actual.version,
        })
      ).status,
      400,
    );
    assert.equal(
      (await prisma.ticket.findUniqueOrThrow({ where: { id: c.id } })).estado,
      "EN_REVISION",
    );
    assert.equal(
      (
        await comando(c.id, "cancelar", e.adminToken, {
          version: actual.version,
          motivo: "Reprogramada",
        })
      ).status,
      200,
    );
    assert.equal(
      await prisma.registroMantencion.count({ where: { ticketId: c.id } }),
      0,
    );
  } finally {
    await limpiar(e);
  }
});

test("convertir conserva equipos y origen; cierre auditado sin registro ficticio; no convierte con ejecución", async () => {
  const e = await crearEscenario("programada-convertir");
  try {
    const solicitud = await createTicket(
      pedir("/api/tickets", "POST", e.credentialToken, {
        tipo: "SOLICITUD",
        titulo: "Instalar",
        descripcionGeneral: "Instalar software",
        equipos: [{ equipoId: e.equipoA.id }],
        categoriaMantencionId: e.categoria.id,
      }),
    );
    const origen = (await solicitud.json()).data;
    assert.equal(solicitud.status, 201);
    const t = await creada(e, { solicitudOrigenId: origen.id });
    assert.equal(t.solicitudOrigenId, origen.id);
    assert.equal(t.itemsEquipo.length, 1);
    assert.equal(
      (await prisma.ticket.findUniqueOrThrow({ where: { id: origen.id } }))
        .estado,
      "CERRADO",
    );
    assert.equal(
      await prisma.registroMantencion.count({ where: { ticketId: origen.id } }),
      0,
    );
    assert.ok(
      await prisma.comentarioTicket.findFirst({
        where: {
          ticketId: origen.id,
          esSistema: true,
          mensaje: { contains: `Convertida en mantención #${t.id}` },
        },
      }),
    );
    assert.equal(
      (await crear(e, { solicitudOrigenId: origen.id })).status,
      409,
    );
    // El enlace se anula sin tocar tenant ni borrar la planificación.
    await prisma.ticket.delete({ where: { id: origen.id } });
    assert.equal(
      (await prisma.ticket.findUniqueOrThrow({ where: { id: t.id } }))
        .solicitudOrigenId,
      null,
    );
    const otra = await prisma.ticket.create({
      data: {
        tenantId: e.tenant.id,
        tipo: "SOLICITUD",
        titulo: "Ya ejecutada",
        laboratorioId: e.laboratorio.id,
        itemsEquipo: {
          create: {
            equipoId: e.equipoA.id,
            descripcionFalla: "x",
            resultado: "APLICADO",
          },
        },
      },
    });
    assert.equal((await crear(e, { solicitudOrigenId: otra.id })).status, 409);
  } finally {
    await limpiar(e);
  }
});

test("chat/listas y outbox contemplan todos los asignados; push solo a destinatarios del tenant", async () => {
  const e = await crearEscenario("programada-chat");
  try {
    for (const u of [e.support, e.otherSupport])
      await prisma.pushDevice.create({
        data: {
          tenantId: e.tenant.id,
          expectedUserId: u.id,
          installationId: randomUUID(),
          platform: "android",
          appVersion: "test",
          tokenCiphertext: "test-no-send",
          tokenFingerprint: randomUUID(),
          leaseExpiresAt: new Date(Date.now() + 3600000),
        },
      });
    const t = await creada(e);
    const event = await prisma.domainEvent.findFirstOrThrow({
      where: {
        tenantId: e.tenant.id,
        aggregateId: String(t.id),
        changeKinds: { has: "created" },
      },
    });
    assert.equal(
      await prisma.eventDelivery.count({
        where: { eventId: event.eventId, sink: "FCM" },
      }),
      2,
    );
    await comando(t.id, "tomar", e.supportToken);
    const ctx = { params: { id: String(t.id) } };
    const comentarComo = (token: string) =>
      comentar(
        pedir(`/api/tickets/${t.id}/comentarios`, "POST", token, {
          mensaje: "Coordinemos el trabajo",
        }),
        ctx,
      );
    assert.equal((await comentarComo(e.otherSupportToken)).status, 403);
    assert.equal((await comentarComo(e.adminToken)).status, 201);
    let vista = await getTicket(
      pedir(`/api/tickets/${t.id}`, "GET", e.otherSupportToken),
      ctx,
    );
    assert.equal((await vista.json()).data.puedeComentar, false);
    await comando(t.id, "tomar", e.otherSupportToken);
    assert.equal((await comentarComo(e.supportToken)).status, 201);
    const ultimo = await prisma.domainEvent.findFirstOrThrow({
      where: {
        tenantId: e.tenant.id,
        aggregateId: String(t.id),
        changeKinds: { has: "commented" },
      },
      orderBy: { aggregateVersion: "desc" },
    });
    const push = await prisma.eventDelivery.findMany({
      where: { eventId: ultimo.eventId, sink: "FCM" },
    });
    assert.deepEqual(
      push.map((p) => p.pushExpectedUserId),
      [e.otherSupport.id],
    );
    for (const user of [e.support, e.otherSupport]) {
      const lista = await listTickets(
        pedir(`/api/tickets?asignadoA=${user.id}`, "GET", e.supportToken),
      );
      assert.ok((await lista.json()).some((r: any) => r.id === t.id));
    }
    // Las mantenciones programadas tienen su propia vista del tablero
    // (RF041 opción B): ya no aparecen mezcladas en `?soloMios=1` de
    // reportes, así que "todos los asignados" se verifica en
    // `?vista=mantenciones`, filtrando por uno de los soportes.
    const board = await tablero(
      pedir(`/api/tickets/tablero?vista=mantenciones&soporte=${e.support.id}`, "GET", e.supportToken),
    );
    const boardBody = await board.json();
    const nombresAsignados = boardBody.data.columnas
      .flatMap((c: any) => c.tarjetas)
      .flatMap((ticket: any) => ticket.asignados.map((a: any) => a.nombre));
    assert.ok(nombresAsignados.includes("soporte Solic"));
    assert.ok(nombresAsignados.includes("ajeno Solic"));
    await comando(t.id, "dejar", e.supportToken);
    const release = await prisma.domainEvent.findFirstOrThrow({
      where: {
        tenantId: e.tenant.id,
        aggregateId: String(t.id),
        changeKinds: { has: "released" },
      },
    });
    assert.ok(
      (release.queryKeys as string[]).includes(
        `tenant:${e.tenant.id}:tickets:assigned:${e.support.id}`,
      ),
    );
    assert.match(
      JSON.stringify(release.beforeScopes),
      new RegExp(e.support.id),
    );
    assert.doesNotMatch(
      JSON.stringify(release.afterScopes),
      new RegExp(e.support.id),
    );
  } finally {
    await limpiar(e);
  }
});

test("resultados simultáneos en distintos equipos cierran una vez; falla derivada bloquea resolución", async () => {
  const e = await crearEscenario("programada-concurrencia");
  try {
    const t = await creada(e, {
      alcanceEspacioCompleto: false,
      equipoIds: [e.equipoA.id, e.equipoB.id],
    });
    await comando(t.id, "tomar", e.supportToken);
    await comando(t.id, "tomar", e.otherSupportToken);
    const results = await Promise.all(
      t.itemsEquipo.map((i: any, n: number) =>
        marcar(i.id, n ? e.supportToken : e.otherSupportToken, {
          resultado: "APLICADO",
          version: 1,
        }),
      ),
    );
    assert.deepEqual(
      results.map((r) => r.status),
      [200, 200],
    );
    assert.equal(
      await prisma.registroMantencion.count({ where: { ticketId: t.id } }),
      1,
    );
    const falla = await creada(e, {
      alcanceEspacioCompleto: false,
      equipoIds: [e.equipoA.id],
    });
    await comando(falla.id, "tomar", e.supportToken);
    const item = falla.itemsEquipo[0];
    assert.equal(
      (
        await marcar(item.id, e.supportToken, {
          resultado: "CON_FALLA",
          version: 1,
        })
      ).status,
      400,
    );
    assert.equal(
      (
        await marcar(item.id, e.supportToken, {
          resultado: "CON_FALLA",
          detalle: "Puerto dañado",
          version: 1,
        })
      ).status,
      200,
    );
    assert.equal(
      (await prisma.ticket.findUniqueOrThrow({ where: { id: falla.id } }))
        .estado,
      "EN_REVISION",
    );
    const enlazada = await linkFailure(
      pedir(`/api/tickets/items/${item.id}/falla`, "POST", e.supportToken, {
        descripcion: "Puerto dañado",
      }),
      { params: { id: String(item.id) } },
    );
    assert.equal(enlazada.status, 201);
    assert.equal(
      (
        await marcar(item.id, e.supportToken, {
          resultado: "APLICADO",
          version: 2,
        })
      ).status,
      409,
    );
    assert.equal(
      (
        await prisma.ticketEquipoItem.findUniqueOrThrow({
          where: { id: item.id },
        })
      ).resultado,
      "CON_FALLA",
    );
  } finally {
    await limpiar(e);
  }
});

test("omitir exige detalle, autocierre conserva motivos y reintento idempotente no duplica planificación", async () => {
  const e = await crearEscenario("programada-idempotencia");
  try {
    const request = pedir(
      "/api/mantenciones-programadas",
      "POST",
      e.adminToken,
      {
        laboratorioId: e.laboratorio.id,
        categoriaMantencionId: e.categoria.id,
        periodo: "2027-1",
        descripcion: "Revisar",
        alcanceEspacioCompleto: false,
        equipoIds: [e.equipoA.id],
      },
    );
    const replay = new NextRequest(request.clone());
    const first = await crearProgramada(request);
    const second = await crearProgramada(replay);
    assert.equal(first.status, 201);
    assert.equal(second.status, 201);
    const t = (await first.json()).data.ticket;
    assert.equal((await second.json()).data.ticket.id, t.id);
    assert.equal(
      await prisma.ticket.count({ where: { tenantId: e.tenant.id } }),
      1,
    );
    await comando(t.id, "tomar", e.supportToken);
    const item = t.itemsEquipo[0];
    assert.equal(
      (
        await marcar(item.id, e.supportToken, {
          resultado: "OMITIDO",
          version: 1,
        })
      ).status,
      400,
    );
    assert.equal(
      (
        await marcar(item.id, e.supportToken, {
          resultado: "OMITIDO",
          detalle: "Equipo fuera de servicio",
          version: 1,
        })
      ).status,
      200,
    );
    const registro = await prisma.registroMantencion.findFirstOrThrow({
      where: { ticketId: t.id },
    });
    assert.match(registro.descripcion, /fuera de servicio/);
    assert.equal(
      (await prisma.ticket.findUniqueOrThrow({ where: { id: t.id } }))
        .cerradoConExcepciones,
      true,
    );
  } finally {
    await limpiar(e);
  }
});

test("se conserva historial al borrar soporte/laboratorio y al editar con categoría desactivada", async () => {
  const e = await crearEscenario("programada-historial");
  try {
    const t = await creada(e);
    await comando(t.id, "tomar", e.supportToken);
    const deletion = await deleteUser(
      pedir(`/api/usuarios/${e.support.id}`, "DELETE", e.adminToken),
      { params: { id: e.support.id } },
    );
    assert.equal(deletion.status, 409);
    assert.match((await deletion.json()).error.message, /Desactiva/);
    const actual = await prisma.ticket.findUniqueOrThrow({
      where: { id: t.id },
    });
    await prisma.categoriaMantencion.update({
      where: { id: e.categoria.id },
      data: { activo: false },
    });
    const edit = await comando(t.id, "editar", e.adminToken, {
      version: actual.version,
      descripcion: "Descripción corregida",
      periodo: "2028-1",
      categoriaMantencionId: e.categoria.id,
    });
    assert.equal(edit.status, 200);
    assert.match((await edit.json()).data.ticket.titulo, /2028-1/);
    await prisma.credencialDocente.update({
      where: { id: e.credential.id },
      data: { laboratorioId: null },
    });
    await prisma.equipo.updateMany({
      where: { tenantId: e.tenant.id },
      data: { laboratorioId: null },
    });
    const labDeletion = await deleteLab(
      pedir(`/api/laboratorios/${e.laboratorio.id}`, "DELETE", e.adminToken),
      { params: { id: String(e.laboratorio.id) } },
    );
    assert.equal(labDeletion.status, 409);
    assert.match((await labDeletion.json()).error.message, /programadas/);
  } finally {
    await limpiar(e);
  }
});

async function solicitudParaConvertir(e: Escenario) {
  const response = await createTicket(
    pedir("/api/tickets", "POST", e.credentialToken, {
      tipo: "SOLICITUD",
      titulo: "Instalar software",
      descripcionGeneral: "Instalar software en el laboratorio",
      categoriaMantencionId: e.categoria.id,
      equipos: [{ equipoId: e.equipoA.id }],
    }),
  );
  assert.equal(response.status, 201);
  const origen = (await response.json()).data;
  await prisma.ticket.update({
    where: { id: origen.id },
    data: { asignadoA: e.support.id, asignadoANombre: "soporte Solic" },
  });
  return prisma.ticket.findUniqueOrThrow({
    where: { id: origen.id },
    include: { itemsEquipo: true },
  });
}
function assertConvertida(
  response: Response,
  payload: any,
  mantencionId: number,
) {
  assert.equal(response.status, 409, JSON.stringify(payload));
  assert.equal(
    payload.error.message,
    `Esta solicitud se convirtió en la mantención #${mantencionId}`,
  );
  assert.equal(payload.error.details.mantencionId, mantencionId);
}

test("R1 exacto: convertir → reabrir ADMIN → reconvertir no duplica, aun cancelada o reabierta por otra vía", async () => {
  const e = await crearEscenario("conversion-permanente-admin");
  try {
    const origen = await solicitudParaConvertir(e);
    const mantencion = await creada(e, { solicitudOrigenId: origen.id });
    const ctx = { params: { id: String(origen.id) } };
    const reopen = await reopenTicket(
      pedir(`/api/tickets/${origen.id}/reabrir`, "POST", e.adminToken, {
        equiposSeleccionados: origen.itemsEquipo.map((i) => i.id),
      }),
      ctx,
    );
    assertConvertida(reopen, await reopen.json(), mantencion.id);
    const reconversion = await crear(e, { solicitudOrigenId: origen.id });
    assertConvertida(reconversion, await reconversion.json(), mantencion.id);
    assert.equal(
      await prisma.ticket.count({ where: { solicitudOrigenId: origen.id } }),
      1,
    );
    assert.equal(
      await prisma.ticketReapertura.count({ where: { ticketId: origen.id } }),
      0,
    );
    const cancel = await comando(mantencion.id, "cancelar", e.adminToken, {
      version: mantencion.version,
      motivo: "No se ejecutará este semestre",
    });
    assert.equal(cancel.status, 200);
    // Una reapertura por SQL/importación tampoco devuelve trabajo al origen.
    await prisma.ticket.update({
      where: { id: origen.id },
      data: { estado: "PENDIENTE", fechaCierre: null },
    });
    const trasCancelar = await crear(e, { solicitudOrigenId: origen.id });
    assertConvertida(trasCancelar, await trasCancelar.json(), mantencion.id);
    const detail = await getTicket(
      pedir(`/api/tickets/${origen.id}`, "GET", e.adminToken),
      ctx,
    );
    const data = (await detail.json()).data;
    assert.equal(data.mantencionesDerivadas[0].id, mantencion.id);
    assert.equal(data.puedeComentar, false);
    assert.equal(
      await prisma.registroMantencion.count({
        where: { tenantId: e.tenant.id },
      }),
      0,
    );
  } finally {
    await limpiar(e);
  }
});

test("R1 exacto: convertir → reabrir soporte → marcar → cerrar y falla derivada quedan bloqueados", async () => {
  const e = await crearEscenario("conversion-permanente-soporte");
  try {
    const origen = await solicitudParaConvertir(e);
    const mantencion = await creada(e, { solicitudOrigenId: origen.id });
    const ctx = { params: { id: String(origen.id) } };
    const item = origen.itemsEquipo[0];
    const reopen = await reopenTicket(
      pedir(`/api/tickets/${origen.id}/reabrir`, "POST", e.supportToken, {
        equiposSeleccionados: [item.id],
      }),
      ctx,
    );
    assertConvertida(reopen, await reopen.json(), mantencion.id);
    const result = await marcar(item.id, e.supportToken, {
      resultado: "APLICADO",
    });
    assertConvertida(result, await result.json(), mantencion.id);
    const close = await closeTicket(
      pedir(`/api/tickets/${origen.id}/close`, "POST", e.supportToken, {
        categoriaMantencionId: e.categoria.id,
      }),
      ctx,
    );
    assertConvertida(close, await close.json(), mantencion.id);
    // Aun con estado y resultado manipulados, las rutas no ejecutan el origen.
    await prisma.ticket.update({
      where: { id: origen.id },
      data: { estado: "EN_REVISION", fechaCierre: null },
    });
    await prisma.ticketEquipoItem.update({
      where: { id: item.id },
      data: { resultado: "CON_FALLA" },
    });
    const retry = await marcar(item.id, e.supportToken, {
      resultado: "APLICADO",
    });
    assertConvertida(retry, await retry.json(), mantencion.id);
    const failure = await linkFailure(
      pedir(`/api/tickets/items/${item.id}/falla`, "POST", e.supportToken, {
        descripcion: "Falla que no se debe duplicar",
      }),
      { params: { id: String(item.id) } },
    );
    assertConvertida(failure, await failure.json(), mantencion.id);
    const closeAgain = await closeTicket(
      pedir(`/api/tickets/${origen.id}/close`, "POST", e.adminToken, {
        categoriaMantencionId: e.categoria.id,
      }),
      ctx,
    );
    assertConvertida(closeAgain, await closeAgain.json(), mantencion.id);
    assert.equal(
      await prisma.registroMantencion.count({
        where: { tenantId: e.tenant.id },
      }),
      0,
    );
    assert.equal(
      await prisma.ticket.count({ where: { solicitudItemOrigenId: item.id } }),
      0,
    );
    assert.equal(
      (
        await prisma.ticketEquipoItem.findUniqueOrThrow({
          where: { id: item.id },
        })
      ).resultado,
      "CON_FALLA",
    );
    assert.equal(
      await prisma.ticketReapertura.count({ where: { ticketId: origen.id } }),
      0,
    );
  } finally {
    await limpiar(e);
  }
});

test("R1 carrera: dos conversiones simultáneas dejan una mantención y el perdedor recibe el mismo 409 enlazado", async () => {
  const e = await crearEscenario("conversion-carrera");
  try {
    const origen = await solicitudParaConvertir(e);
    const responses = await Promise.all([
      crear(e, { solicitudOrigenId: origen.id }),
      crear(e, { solicitudOrigenId: origen.id }),
    ]);
    assert.deepEqual(responses.map((r) => r.status).sort(), [201, 409]);
    const win = (await responses.find((r) => r.status === 201)!.json()).data
      .ticket;
    const lost = responses.find((r) => r.status === 409)!;
    assertConvertida(lost, await lost.json(), win.id);
    assert.equal(
      await prisma.ticket.count({ where: { solicitudOrigenId: origen.id } }),
      1,
    );
    assert.equal(
      (await prisma.ticket.findUniqueOrThrow({ where: { id: origen.id } }))
        .estado,
      "CERRADO",
    );
    assert.equal(
      await prisma.comentarioTicket.count({
        where: {
          ticketId: origen.id,
          mensaje: { startsWith: "Convertida en mantención #" },
        },
      }),
      1,
    );
    await assert.rejects(
      prisma.ticket.create({
        data: {
          tenantId: e.tenant.id,
          titulo: "Duplicada por otra vía",
          solicitudOrigenTenantId: e.tenant.id,
          solicitudOrigenId: origen.id,
        },
      }),
      (error: any) => error.code === "P2002",
    );
  } finally {
    await limpiar(e);
  }
});

test.after(async () => {
  await prisma.$disconnect();
});
