import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { config as loadEnv } from "dotenv";

// Carga explícita del entorno, igual que las otras suites de integración: nunca
// pisa el DATABASE_URL que pasa el arnés de Postgres efímero.
const testDir = path.dirname(fileURLToPath(import.meta.url));
loadEnv({ path: path.resolve(testDir, "../.env.local") });
loadEnv({ path: path.resolve(testDir, "../.env") });

import { RolUsuario, TenantStatus, UserAccountState } from "@prisma/client";
import { NextRequest } from "next/server";
import { issueAccessSession } from "../src/lib/auth/session";
import { prisma } from "../src/lib/prisma";
import { DELETE as deleteUser } from "../src/app/api/usuarios/[id]/route";

/**
 * Un usuario que ya inició sesión en el móvil tiene dispositivos push, y las
 * entregas FCM apuntan a esos dispositivos. Borrarlo debe funcionar igual.
 */

const database = process.env.DATABASE_URL ? new URL(process.env.DATABASE_URL) : null;
const efimera = database?.hostname === "127.0.0.1" && database.port !== "5433";

const pedir = (url: string, method: string, token: string) =>
  new NextRequest(`http://localhost${url}`, {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
      "idempotency-key": randomUUID(),
    },
  });

test(
  "borrar un usuario con dispositivos push y entregas pendientes",
  { skip: !efimera && "Requiere Postgres efímero, nunca la BD local" },
  async () => {
    const suffix = `${Date.now()}-${process.pid}-${Math.floor(Math.random() * 1e6)}`;
    const tenant = await prisma.tenant.create({
      data: { status: TenantStatus.ACTIVE, slug: `borrado-${suffix}`, nombre: `Borrado ${suffix}` },
    });
    const usuario = (nombre: string, rol: RolUsuario) =>
      prisma.usuario.create({
        data: {
          tenantId: tenant.id,
          email: `borrado-${nombre}-${suffix}@example.test`,
          nombre,
          apellido: "Borrado",
          rut: `BORRADO-${nombre}-${suffix}`,
          telefono: "900000000",
          rol,
          activo: true,
          accountState: UserAccountState.ACTIVE,
          emailVerificado: true,
          authCredential: { create: { passwordHash: "integration-not-used" } },
        },
      });
    const admin = await usuario("admin", RolUsuario.ADMIN);
    const otroAdmin = await usuario("otro-admin", RolUsuario.ADMIN);
    const soporte = await usuario("soporte", RolUsuario.SOPORTE_TECNICO);
    const sesionAdmin = await issueAccessSession({
      kind: "USER",
      id: admin.id,
      tenantId: tenant.id,
      tenantAccessEpoch: 0,
      role: admin.rol,
      authEpoch: admin.authEpoch,
      email: admin.email,
    });

    const dispositivo = (etiqueta: string) =>
      prisma.pushDevice.create({
        data: {
          tenantId: tenant.id,
          installationId: `install-${etiqueta}-${suffix}`,
          expectedUserId: soporte.id,
          platform: "android",
          appVersion: "test",
          tokenCiphertext: "cipher",
          tokenFingerprint: `fp-${etiqueta}-${suffix}`,
          leaseExpiresAt: new Date(Date.now() + 3_600_000),
        },
      });
    const activo = await dispositivo("activo");
    const revocado = await dispositivo("revocado");
    await prisma.pushDevice.update({
      where: { id: revocado.id },
      data: { state: "REVOKED", revokedAt: new Date() },
    });

    const evento = await prisma.domainEvent.create({
      data: {
        eventId: randomUUID(),
        tenantId: tenant.id,
        correlationId: randomUUID(),
        type: "TicketChanged",
        aggregateType: "TICKET",
        aggregateId: `borrado-${suffix}`,
        aggregateVersion: 1,
        actorKind: "SYSTEM",
        actorId: "test",
        changeKinds: ["created"],
        beforeScopes: [],
        afterScopes: [],
        queryKeys: [],
        occurredAt: new Date(),
        payload: {},
      },
    });
    const entrega = (dispositivoId: string, status: "PENDING" | "DELIVERED") =>
      prisma.eventDelivery.create({
        data: {
          eventId: evento.eventId,
          tenantId: tenant.id,
          sink: "FCM",
          destinationKey: `device:${dispositivoId}`,
          orderingKey: `order:${dispositivoId}:${status}`,
          pushDeviceId: dispositivoId,
          pushExpectedUserId: soporte.id,
          status,
        },
      });
    const pendiente = await entrega(activo.id, "PENDING");
    const entregada = await entrega(revocado.id, "DELIVERED");

    try {
      const borrado = await deleteUser(
        pedir(`/api/usuarios/${soporte.id}`, "DELETE", sesionAdmin.accessToken),
        { params: { id: soporte.id } },
      );
      assert.equal(borrado.status, 204);

      assert.equal(await prisma.usuario.count({ where: { id: soporte.id } }), 0);
      assert.equal(await prisma.pushDevice.count({ where: { tenantId: tenant.id } }), 0);

      // El historial de entregas se conserva, sin apuntar al dispositivo borrado.
      const pendienteDespues = await prisma.eventDelivery.findUniqueOrThrow({
        where: { id: pendiente.id },
      });
      assert.equal(pendienteDespues.pushDeviceId, null);
      assert.equal(pendienteDespues.status, "FAILED");
      assert.equal(pendienteDespues.lastError, "PUSH_DEVICE_REVOKED");
      const entregadaDespues = await prisma.eventDelivery.findUniqueOrThrow({
        where: { id: entregada.id },
      });
      assert.equal(entregadaDespues.pushDeviceId, null);
      assert.equal(entregadaDespues.status, "DELIVERED");
    } finally {
      await prisma.eventDelivery.deleteMany({ where: { tenantId: tenant.id } });
      await prisma.domainEvent.deleteMany({ where: { tenantId: tenant.id } });
      await prisma.idempotencyRecord.deleteMany({ where: { principalId: admin.id } });
      await prisma.auditLog.deleteMany({ where: { tenantId: tenant.id } });
      await prisma.principalRevocation.deleteMany({ where: { tenantId: tenant.id } });
      await prisma.pushDevice.deleteMany({ where: { tenantId: tenant.id } });
      await prisma.authCredential.deleteMany({ where: { userId: { in: [admin.id, otroAdmin.id, soporte.id] } } });
      await prisma.usuario.deleteMany({ where: { tenantId: tenant.id } });
      await prisma.tenant.delete({ where: { id: tenant.id } });
    }
  },
);
