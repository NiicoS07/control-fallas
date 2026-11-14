import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { config as loadEnv } from "dotenv";
const testDir = path.dirname(fileURLToPath(import.meta.url));
loadEnv({ path: path.resolve(testDir, "../.env.local") });
loadEnv({ path: path.resolve(testDir, "../.env") });

import { NextRequest } from "next/server";
import { RolUsuario, TenantStatus, UserAccountState } from "@prisma/client";
import { issueAccessSession } from "../src/lib/auth/session";
import { prisma } from "../src/lib/prisma";
import { PATCH as patchPerfil } from "../src/app/api/perfil/route";
import { GET as getDetalle } from "../src/app/api/tickets/[id]/route";
import { GET as getComentarios } from "../src/app/api/tickets/[id]/comentarios/route";
import { GET as getTickets } from "../src/app/api/tickets/route";
import { GET as getRecientes } from "../src/app/api/tickets/recientes/route";
import { GET as getTablero } from "../src/app/api/tickets/tablero/route";

test("PATCH perfil conserva versión/auditoría y las lecturas usan el nombre vigente por id", async () => {
  const suffix = `perfil-${Date.now()}-${process.pid}-${randomUUID().slice(0, 8)}`;
  const tenant = await prisma.tenant.create({ data: { status: TenantStatus.ACTIVE, slug: suffix, nombre: `Institución ${suffix}` } });
  const user = await prisma.usuario.create({ data: {
    tenantId: tenant.id,
    email: `${suffix}@example.test`,
    nombre: "Nombre anterior",
    apellido: "Apellido anterior",
    rut: `RUT-${suffix}`,
    telefono: "912345678",
    rol: RolUsuario.SOPORTE_TECNICO,
    accountState: UserAccountState.ACTIVE,
    emailVerificado: true,
  } });
  const ticket = await prisma.ticket.create({ data: {
    tenantId: tenant.id,
    titulo: `Ticket ${suffix}`,
    estado: "EN_REVISION",
    asignadoA: user.id,
    asignadoANombre: user.email,
    reportadoPor: user.id,
    reportadoPorNombre: user.email,
  } });
  await prisma.comentarioTicket.create({ data: {
    tenantId: tenant.id,
    ticketId: ticket.id,
    autorId: user.id,
    autorNombre: user.email,
    autorTipo: "SOPORTE_TECNICO",
    mensaje: "Comentario heredado",
    esSistema: false,
  } });
  await prisma.comentarioTicket.create({ data: {
    tenantId: tenant.id,
    ticketId: ticket.id,
    autorId: `deleted-${suffix}`,
    autorNombre: "Nombre guardado sin usuario",
    autorTipo: "SOPORTE_TECNICO",
    mensaje: "Autor eliminado",
    esSistema: false,
  } });
  const session = await issueAccessSession({
    kind: "USER",
    id: user.id,
    tenantId: tenant.id,
    tenantAccessEpoch: tenant.accessEpoch,
    role: user.rol,
    authEpoch: user.authEpoch,
    email: user.email,
  });
  const request = (url: string, method: string, body?: unknown) => new NextRequest(`http://localhost${url}`, {
    method,
    headers: {
      authorization: `Bearer ${session.accessToken}`,
      "content-type": "application/json",
      "idempotency-key": randomUUID(),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  try {
    const originalVersion = user.version;
    const patch = await patchPerfil(request("/api/perfil", "PATCH", {
      nombre: "Nombre nuevo", apellido: "Apellido nuevo", telefono: "+56 9 1234 5678", version: originalVersion,
    }));
    assert.ok(patch instanceof Response);
    assert.equal(patch.status, 200);
    const profileBody = (await patch.json()).data as { perfil: { nombre: string; apellido: string; telefono: string; version: number } };
    assert.equal(profileBody.perfil.nombre, "Nombre nuevo");
    assert.equal(profileBody.perfil.apellido, "Apellido nuevo");
    assert.equal(profileBody.perfil.telefono, "+56 9 1234 5678");
    assert.equal(profileBody.perfil.version, originalVersion + 1);

    const stale = await patchPerfil(request("/api/perfil", "PATCH", {
      nombre: "Otro", apellido: "Cambio", telefono: "912345678", version: originalVersion,
    }));
    assert.equal(stale.status, 409);
    for (const [field, value] of [["email", "cambio@example.test"], ["rut", "otro-rut"], ["rol", "ADMIN"]] as const) {
      const forbiddenField = await patchPerfil(request("/api/perfil", "PATCH", {
        nombre: "Otro", apellido: "Cambio", telefono: "912345678", version: originalVersion + 1, [field]: value,
      }));
      assert.ok(forbiddenField instanceof Response);
      assert.equal(forbiddenField.status, 400, `${field} no debe ser editable`);
    }

    const audit = await prisma.auditLog.findFirst({ where: { tenantId: tenant.id, accion: "PERFIL_ACTUALIZAR", entidadId: user.id } });
    assert.ok(audit);
    assert.deepEqual(audit?.metadata, {
      antes: { nombre: "Nombre anterior", apellido: "Apellido anterior" },
      despues: { nombre: "Nombre nuevo", apellido: "Apellido nuevo" },
    });

    const detailResponse = await getDetalle(request(`/api/tickets/${ticket.id}`, "GET"), { params: { id: String(ticket.id) } });
    assert.equal(detailResponse.status, 200);
    const detail = (await detailResponse.json()).data as { asignadoANombre: string; comentarios: Array<{ autorNombre: string }> };
    assert.equal(detail.asignadoANombre, "Nombre nuevo Apellido nuevo");
    assert.equal(detail.comentarios.find((comment) => comment.autorNombre === "Nombre nuevo Apellido nuevo")?.autorNombre, "Nombre nuevo Apellido nuevo");

    const listResponse = await getTickets(request("/api/tickets", "GET"));
    assert.equal(listResponse.status, 200);
    const list = await listResponse.json() as Array<{ id: number; asignadoANombre: string; reportadoPorNombre: string }>;
    const listed = list.find((row) => row.id === ticket.id);
    assert.equal(listed?.asignadoANombre, "Nombre nuevo Apellido nuevo");
    assert.equal(listed?.reportadoPorNombre, "Nombre nuevo Apellido nuevo");

    const recentResponse = await getRecientes(request("/api/tickets/recientes", "GET"));
    assert.equal(recentResponse.status, 200);
    const recent = (await recentResponse.json()).data as Array<{ id: number; asignadoANombre: string; reportadoPor: string }>;
    const recentTicket = recent.find((row) => row.id === ticket.id);
    assert.equal(recentTicket?.asignadoANombre, "Nombre nuevo Apellido nuevo");
    assert.equal(recentTicket?.reportadoPor, "Nombre nuevo Apellido nuevo");

    const boardResponse = await getTablero(request("/api/tickets/tablero", "GET"));
    assert.equal(boardResponse.status, 200);
    const board = (await boardResponse.json()).data as { columnas: Array<{ tarjetas: Array<{ id: number; asignadoANombre: string }> }> };
    assert.ok(board.columnas.flatMap((column) => column.tarjetas).some((row) => row.id === ticket.id && row.asignadoANombre === "Nombre nuevo Apellido nuevo"));

    const commentsResponse = await getComentarios(request(`/api/tickets/${ticket.id}/comentarios`, "GET"), { params: { id: String(ticket.id) } });
    assert.equal(commentsResponse.status, 200);
    const comments = (await commentsResponse.json()).data as Array<{ autorNombre: string }>;
    assert.ok(comments.some((comment) => comment.autorNombre === "Nombre nuevo Apellido nuevo"));
    assert.ok(comments.some((comment) => comment.autorNombre === "Nombre guardado sin usuario"));
  } finally {
    await prisma.idempotencyRecord.deleteMany({ where: { principalId: user.id } });
    await prisma.auditLog.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.comentarioTicket.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.ticket.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.authCredential.deleteMany({ where: { userId: user.id } });
    await prisma.usuario.delete({ where: { id: user.id } });
    await prisma.tenant.delete({ where: { id: tenant.id } });
  }
});
