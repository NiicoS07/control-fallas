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
import { crearProgramada, comandoProgramada } from "../src/lib/api/mantencion-programada";
import { PATCH as markResult } from "../src/app/api/tickets/items/[id]/resultado/route";
import { GET as getTablero } from "../src/app/api/tickets/tablero/route";
import type { ColumnaMantencion, TarjetaMantencion } from "../src/lib/tablero/columnas-mantenciones";

/**
 * La vista "Mantenciones programadas" del tablero (RF041 opción B): que
 * agrupe por avance y no por `estado` crudo, que aísle tenants, que el
 * progreso salga bien con equipos listos/con falla/omitidos y varios
 * soportes, y que los filtros y el recorte de las terminales funcionen.
 */

type Escenario = Awaited<ReturnType<typeof crearEscenario>>;

async function crearEscenario(etiqueta: string) {
  const suffix = `${etiqueta}-${Date.now()}-${process.pid}-${Math.floor(Math.random() * 1e6)}`;
  const tenant = await prisma.tenant.create({
    data: { status: TenantStatus.ACTIVE, slug: `tabman-${suffix}`, nombre: `TabMan ${suffix}` },
  });
  const usuario = (nombre: string, rol: RolUsuario) =>
    prisma.usuario.create({
      data: {
        tenantId: tenant.id, email: `tabman-${nombre}-${suffix}@example.test`, nombre, apellido: "Tab",
        rut: `TABMAN-${nombre}-${suffix}`, telefono: "900000000", rol, activo: true,
        accountState: UserAccountState.ACTIVE, emailVerificado: true,
        authCredential: { create: { passwordHash: "integration-not-used" } },
      },
    });
  const support = await usuario("soporte", RolUsuario.SOPORTE_TECNICO);
  const otherSupport = await usuario("otro", RolUsuario.SOPORTE_TECNICO);
  const admin = await usuario("admin", RolUsuario.ADMIN);
  const credential = await prisma.credencialDocente.create({
    data: { tenantId: tenant.id, username: `tabman-${suffix}`, passwordHash: "integration-not-used" },
  });
  const laboratorio = await prisma.laboratorio.create({
    data: { tenantId: tenant.id, nombre: `Lab ${suffix}` },
  });
  const otroLaboratorio = await prisma.laboratorio.create({
    data: { tenantId: tenant.id, nombre: `Lab2 ${suffix}` },
  });
  const tipoEquipo = await prisma.tipoEquipo.create({
    data: { tenantId: tenant.id, nombre: `Tipo ${suffix}` },
  });
  const equipo = (etiquetaEquipo: string, labId = laboratorio.id) =>
    prisma.equipo.create({
      data: {
        tenantId: tenant.id, tipoId: tipoEquipo.id, codigoQR: `TABMAN-${etiquetaEquipo}-${suffix}`,
        laboratorioId: labId, estadoTecnico: "OK",
      },
    });
  const equipoA = await equipo("A");
  const equipoB = await equipo("B");
  const equipoC = await equipo("C");
  const equipoD = await equipo("D", otroLaboratorio.id);
  const categoria = await prisma.categoriaMantencion.create({
    data: { tenantId: tenant.id, nombre: `Limpieza ${suffix}` },
  });
  const sesion = (usuarioLocal: { id: string; rol: RolUsuario; authEpoch: number; email: string }) =>
    issueAccessSession({
      kind: "USER", id: usuarioLocal.id, tenantId: tenant.id, tenantAccessEpoch: 0,
      role: usuarioLocal.rol, authEpoch: usuarioLocal.authEpoch, email: usuarioLocal.email,
    });
  const credentialSession = await issueAccessSession({
    kind: "DESKTOP_CREDENTIAL", id: credential.id, tenantId: tenant.id, tenantAccessEpoch: 0,
    role: "DESKTOP_CREDENTIAL", authEpoch: credential.authEpoch, username: credential.username,
  });
  return {
    tenant, support, otherSupport, admin, credential, laboratorio, otroLaboratorio,
    tipoEquipo, equipoA, equipoB, equipoC, equipoD, categoria,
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
  await prisma.mantencionAsignacion.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.registroMantencion.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.comentarioTicket.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.ticketEquipoItem.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.ticket.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.equipo.deleteMany({ where: { tenantId: e.tenant.id } });
  await prisma.categoriaMantencion.deleteMany({ where: { tenantId: e.tenant.id } });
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
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json", "idempotency-key": randomUUID() },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

async function crear(e: Escenario, extra: Record<string, unknown> = {}, token = e.adminToken) {
  const response = await crearProgramada(
    pedir("/api/mantenciones-programadas", "POST", token, {
      laboratorioId: e.laboratorio.id,
      categoriaMantencionId: e.categoria.id,
      periodo: "2027-1",
      descripcion: "Mantención semestral",
      equipoIds: [e.equipoA.id, e.equipoB.id, e.equipoC.id],
      alcanceEspacioCompleto: false,
      ...extra,
    }),
  );
  const body = await response.json();
  assert.equal(response.status, 201, JSON.stringify(body));
  return body.data.ticket as { id: number; version: number };
}

const comando = (id: number, accion: "tomar" | "dejar" | "cerrar" | "cancelar" | "editar", token: string, body: object = {}) =>
  comandoProgramada(pedir(`/api/mantenciones-programadas/${id}/${accion}`, "POST", token, body), String(id), accion);

const marcar = (itemId: number, token: string, body: object) =>
  markResult(pedir(`/api/tickets/items/${itemId}/resultado`, "PATCH", token, body), { params: { id: String(itemId) } });

const pedirTablero = (query: string, token: string) =>
  new NextRequest(`http://localhost/api/tickets/tablero${query}`, { method: "GET", headers: { authorization: `Bearer ${token}` } });

type ColumnaApi = { columna: ColumnaMantencion; tarjetas: TarjetaMantencion[]; total: number; recortada: boolean };
type Respuesta = { data?: { columnas: ColumnaApi[]; periodos: string[] }; error?: { code?: string; message?: string } };

async function tableroMantenciones(query: string, token: string) {
  const response = await getTablero(pedirTablero(`?vista=mantenciones${query}`, token));
  const payload = (await response.json()) as Respuesta;
  return { status: response.status, payload };
}

function idsDe(columnas: ColumnaApi[], columna: ColumnaMantencion): number[] {
  return columnas.find((c) => c.columna === columna)!.tarjetas.map((t) => t.id);
}

async function itemsDe(ticketId: number) {
  return prisma.ticketEquipoItem.findMany({ where: { ticketId }, orderBy: { id: "asc" } });
}

test("agrupa por avance: sin tomar, en curso, completas y canceladas", async () => {
  const e = await crearEscenario("columnas");
  try {
    const sinTomar = await crear(e);
    const enCurso = await crear(e);
    assert.equal((await comando(enCurso.id, "tomar", e.supportToken)).status, 200);

    const aCerrar = await crear(e);
    assert.equal((await comando(aCerrar.id, "tomar", e.supportToken)).status, 200);
    for (const item of await itemsDe(aCerrar.id)) {
      assert.equal((await marcar(item.id, e.supportToken, { resultado: "APLICADO", version: item.version })).status, 200);
    }

    const aCancelar = await crear(e);
    assert.equal(
      (await comando(aCancelar.id, "cancelar", e.adminToken, { version: 1, motivo: "Ya no corresponde" })).status,
      200,
    );

    const { status, payload } = await tableroMantenciones("", e.supportToken);
    assert.equal(status, 200);
    const columnas = payload.data!.columnas;
    assert.deepEqual(columnas.map((c) => c.columna), ["SIN_TOMAR", "EN_CURSO", "COMPLETAS", "CANCELADAS"]);
    assert.deepEqual(idsDe(columnas, "SIN_TOMAR"), [sinTomar.id]);
    assert.deepEqual(idsDe(columnas, "EN_CURSO"), [enCurso.id]);
    assert.deepEqual(idsDe(columnas, "COMPLETAS"), [aCerrar.id]);
    assert.deepEqual(idsDe(columnas, "CANCELADAS"), [aCancelar.id]);

    const completa = columnas.find((c) => c.columna === "COMPLETAS")!.tarjetas[0];
    assert.equal(completa.estado, "CERRADO");
    assert.ok(completa.fechaCierre, "una mantención completa trae fecha de cierre");
    const cancelada = columnas.find((c) => c.columna === "CANCELADAS")!.tarjetas[0];
    assert.equal(cancelada.estado, "CANCELADO");
    assert.ok(cancelada.fechaCierre);
  } finally {
    await limpiar(e);
  }
});

test("solo muestra el tenant propio", async () => {
  const e = await crearEscenario("tenant");
  const ajeno = await crearEscenario("ajeno");
  try {
    const propia = await crear(e);
    const delOtro = await crear(ajeno);

    const { payload } = await tableroMantenciones("", e.supportToken);
    assert.deepEqual(idsDe(payload.data!.columnas, "SIN_TOMAR"), [propia.id]);
    const todos = payload.data!.columnas.flatMap((c) => c.tarjetas.map((t) => t.id));
    assert.ok(!todos.includes(delOtro.id), "una mantención de otro tenant no puede aparecer");
  } finally {
    await limpiar(e);
    await limpiar(ajeno);
  }
});

test("el tablero es de admin y soporte: la credencial docente no entra", async () => {
  const e = await crearEscenario("roles");
  try {
    await crear(e);
    assert.equal((await tableroMantenciones("", e.adminToken)).status, 200);
    assert.equal((await tableroMantenciones("", e.supportToken)).status, 200);
    const docente = await tableroMantenciones("", e.credentialToken);
    assert.equal(docente.status, 403);
    assert.equal(docente.payload.error?.code, "FORBIDDEN");
  } finally {
    await limpiar(e);
  }
});

test("el progreso refleja equipos listos, con falla y omitidos, con varios soportes asignados", async () => {
  const e = await crearEscenario("progreso");
  try {
    const ticket = await crear(e);
    assert.equal((await comando(ticket.id, "tomar", e.supportToken)).status, 200);
    assert.equal((await comando(ticket.id, "tomar", e.otherSupportToken)).status, 200);

    const [itemA, itemB, itemC] = await itemsDe(ticket.id);
    assert.equal((await marcar(itemA.id, e.supportToken, { resultado: "APLICADO", version: itemA.version })).status, 200);
    assert.equal(
      (await marcar(itemB.id, e.supportToken, { resultado: "CON_FALLA", detalle: "No prende", version: itemB.version })).status,
      200,
    );
    assert.equal(
      (await marcar(itemC.id, e.otherSupportToken, { resultado: "OMITIDO", detalle: "Sin acceso al equipo", version: itemC.version })).status,
      200,
    );

    const { payload } = await tableroMantenciones("", e.supportToken);
    // Con un equipo CON_FALLA no cierra sola: sigue abierta, con sus dos
    // soportes (tomar no se deshace al marcar resultados).
    assert.deepEqual(idsDe(payload.data!.columnas, "EN_CURSO"), [ticket.id]);
    const tarjeta = payload.data!.columnas.find((c) => c.columna === "EN_CURSO")!.tarjetas[0];
    assert.deepEqual(tarjeta.progreso, { total: 3, listos: 1, resueltos: 2 });
    assert.equal(tarjeta.conFalla, 1);
    assert.equal(tarjeta.omitidos, 1);
    assert.deepEqual(
      tarjeta.asignados.map((a) => a.usuarioId).sort(),
      [e.support.id, e.otherSupport.id].sort(),
    );
  } finally {
    await limpiar(e);
  }
});

test("filtra por periodo, laboratorio y soporte asignado", async () => {
  const e = await crearEscenario("filtros");
  try {
    const periodoA = await crear(e, { periodo: "2027-1" });
    const periodoB = await crear(e, { periodo: "2027-2" });
    const otroLab = await crear(e, { laboratorioId: e.otroLaboratorio.id, equipoIds: [e.equipoD.id] });
    const tomadaPorOtro = await crear(e);
    assert.equal((await comando(tomadaPorOtro.id, "tomar", e.otherSupportToken)).status, 200);

    const porPeriodo = await tableroMantenciones("&periodo=2027-1", e.supportToken);
    const idsPeriodo = porPeriodo.payload.data!.columnas.flatMap((c) => c.tarjetas.map((t) => t.id));
    assert.ok(idsPeriodo.includes(periodoA.id));
    assert.ok(!idsPeriodo.includes(periodoB.id));

    const porLab = await tableroMantenciones(`&laboratorio=${e.otroLaboratorio.id}`, e.supportToken);
    const idsLab = porLab.payload.data!.columnas.flatMap((c) => c.tarjetas.map((t) => t.id));
    assert.deepEqual(idsLab, [otroLab.id]);

    const porSoporte = await tableroMantenciones(`&soporte=${e.otherSupport.id}`, e.supportToken);
    const idsSoporte = porSoporte.payload.data!.columnas.flatMap((c) => c.tarjetas.map((t) => t.id));
    assert.deepEqual(idsSoporte, [tomadaPorOtro.id]);

    assert.deepEqual([...porPeriodo.payload.data!.periodos].sort(), ["2027-1", "2027-2"]);
  } finally {
    await limpiar(e);
  }
});

test("el filtro de periodo es igualdad exacta, no una busqueda parcial", async () => {
  // Hallazgo de la revisión fría: la UI ofrece un <select> con los períodos
  // que existen, así que "2027-1" no puede traer también "2027-10" (que lo
  // contiene como substring) ni nada que lo contenga a él.
  const e = await crearEscenario("periodo-exacto");
  try {
    const corto = await crear(e, { periodo: "2027-1" });
    const prefijado = await crear(e, { periodo: "2027-10" });
    const envuelto = await crear(e, { periodo: "x2027-1x" });

    const { payload } = await tableroMantenciones("&periodo=2027-1", e.supportToken);
    const ids = payload.data!.columnas.flatMap((c) => c.tarjetas.map((t) => t.id));
    assert.deepEqual(ids, [corto.id]);
    assert.ok(!ids.includes(prefijado.id), "2027-1 no debe traer 2027-10");
    assert.ok(!ids.includes(envuelto.id), "2027-1 no debe traer x2027-1x");
  } finally {
    await limpiar(e);
  }
});

test("un filtro mal escrito es 400 y no un tablero vacio en silencio", async () => {
  const e = await crearEscenario("malos");
  try {
    for (const query of [
      "&laboratorio=lab:1",
      "&laboratorio=abc",
      "&laboratorio=0",
      // Fuera del rango de un Int de Postgres: sin el chequeo de rango, Prisma
      // rechaza la consulta y queda como 500, no 400 (hallazgo de la revisión fría).
      "&laboratorio=99999999999",
      "&soporte=" + encodeURIComponent("tiene espacio"),
      "&periodo=" + "x".repeat(81),
    ]) {
      const { status, payload } = await tableroMantenciones(query, e.supportToken);
      assert.equal(status, 400, `${query} deberia ser 400`);
      assert.equal(payload.error?.code, "BAD_REQUEST", query);
    }
  } finally {
    await limpiar(e);
  }
});

test("las columnas terminales se recortan a las ultimas N, por fecha de cierre", async () => {
  const e = await crearEscenario("recorte");
  try {
    const comun = {
      tenantId: e.tenant.id, titulo: "Mantención de relleno", tipo: "MANTENCION" as const,
      mantencionProgramada: true, periodo: "2027-1", laboratorioId: e.laboratorio.id,
      categoriaMantencionId: e.categoria.id, estado: "CERRADO" as const,
    };
    await prisma.ticket.createMany({
      data: Array.from({ length: 16 }, (_, i) => ({
        ...comun, fechaCierre: new Date(Date.UTC(2027, 0, i + 1)),
      })),
    });

    const { payload } = await tableroMantenciones("", e.supportToken);
    const completas = payload.data!.columnas.find((c) => c.columna === "COMPLETAS")!;
    assert.equal(completas.total, 16);
    assert.equal(completas.tarjetas.length, 15, "se recorta al tope de terminales");
    assert.equal(completas.recortada, true);
    // Lo que queda es lo más reciente: el día 16 de enero, no el 1.
    assert.ok(completas.tarjetas[0].fechaCierre!.startsWith("2027-01-16"));
  } finally {
    await limpiar(e);
  }
});
