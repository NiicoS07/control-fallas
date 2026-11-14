import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { NextRequest } from "next/server";
import { RolUsuario, TenantStatus, UserAccountState } from "@prisma/client";
import { prisma } from "../src/lib/prisma";
import { issueAccessSession } from "../src/lib/auth/session";
import { GET as getDashboard } from "../src/app/api/estadisticas/dashboard/route";
import { GET as getExport } from "../src/app/api/reportes/tickets/export/route";
import { GET as getMantencionesExport } from "../src/app/api/mantenciones/export/route";

test("dashboard y exportación por tipo respetan tenant y columnas de solicitudes", async () => {
  const suffix = randomUUID().slice(0, 8);
  const tenants = await Promise.all([
    prisma.tenant.create({
      data: {
        slug: `stats-a-${suffix}`,
        nombre: "Stats A",
        status: TenantStatus.ACTIVE,
      },
    }),
    prisma.tenant.create({
      data: {
        slug: `stats-b-${suffix}`,
        nombre: "Stats B",
        status: TenantStatus.ACTIVE,
      },
    }),
  ]);
  const usuario = await prisma.usuario.create({
    data: {
      tenantId: tenants[0].id,
      email: `stats-${suffix}@example.test`,
      rol: RolUsuario.ADMIN,
      nombre: "Stats",
      apellido: "Test",
      rut: `stats-${suffix}`,
      telefono: "900000000",
      activo: true,
      emailVerificado: true,
      accountState: UserAccountState.ACTIVE,
      authCredential: { create: { passwordHash: "integration-not-used" } },
    },
  });
  const sesion = await issueAccessSession({
    kind: "USER",
    id: usuario.id,
    tenantId: tenants[0].id,
    tenantAccessEpoch: tenants[0].accessEpoch,
    role: usuario.rol,
    authEpoch: 0,
    email: usuario.email,
  });
  const tickets = [
    { tipo: "FALLA" as const, mantencionProgramada: false },
    { tipo: "SOLICITUD" as const, mantencionProgramada: false },
    { tipo: "MANTENCION" as const, mantencionProgramada: false },
    { tipo: "MANTENCION" as const, mantencionProgramada: true },
  ];
  let laboratorioId: number | null = null;
  let categoriaId: number | null = null;
  try {
    const laboratorio = await prisma.laboratorio.create({
      data: { tenantId: tenants[0].id, nombre: `Lab ${suffix}` },
    });
    laboratorioId = laboratorio.id;
    const categoria = await prisma.categoriaMantencion.create({
      data: { tenantId: tenants[0].id, nombre: `Categoria ${suffix}` },
    });
    categoriaId = categoria.id;
    await prisma.registroMantencion.create({
      data: {
        tenantId: tenants[0].id,
        laboratorioId,
        categoriaId,
        clase: "MANTENCION",
        descripcion: "Mantención preventiva de prueba",
        autorId: usuario.id,
        autorNombre: "Stats Test",
      },
    });
    for (const ticket of tickets) {
      await prisma.ticket.create({
        data: {
          tenantId: tenants[0].id,
          titulo: `Ticket ${ticket.tipo}`,
          estado: ticket.tipo === "SOLICITUD" ? "REPARADO" : "PENDIENTE",
          ...ticket,
          ...(ticket.mantencionProgramada
            ? {
                periodo: "2027-1",
                laboratorioId,
                categoriaMantencionId: categoriaId,
              }
            : {}),
        },
      });
    }
    await prisma.ticket.create({
      data: {
        tenantId: tenants[1].id,
        titulo: "Falla otro tenant",
        tipo: "FALLA",
      },
    });

    const dashboard = async (tipo: string) => {
      const request = new NextRequest(
        `http://localhost/api/estadisticas/dashboard?tipo=${tipo}`,
        {
          headers: { authorization: `Bearer ${sesion.accessToken}` },
        },
      );
      return getDashboard(request);
    };
    const fallas = await (await dashboard("FALLA")).json();
    const solicitudes = await (await dashboard("SOLICITUD")).json();
    assert.equal(fallas.data.totalTickets, 2);
    assert.equal(solicitudes.data.totalTickets, 1);

    const exportRequest = new NextRequest(
      "http://localhost/api/reportes/tickets/export?tipo=SOLICITUD&format=csv",
      { headers: { authorization: `Bearer ${sesion.accessToken}` } },
    );
    const csvResponse = await getExport(exportRequest);
    const csv = await csvResponse.text();
    assert.equal(csvResponse.status, 200);
    assert.match(csv, /Completado/);
    assert.doesNotMatch(csv, /Prioridad/);
    assert.doesNotMatch(csv, /Falla otro tenant/);

    const preview = await getExport(
      new NextRequest(
        "http://localhost/api/reportes/tickets/export?tipo=FALLA&format=csv&preview=true",
        { headers: { authorization: `Bearer ${sesion.accessToken}` } },
      ),
    );
    assert.equal((await preview.json()).data.total, 2);

    const mantencionesCsv = await getMantencionesExport(
      new NextRequest("http://localhost/api/mantenciones/export?format=csv", {
        headers: { authorization: `Bearer ${sesion.accessToken}` },
      }),
    );
    const contenidoMantenciones = await mantencionesCsv.text();
    assert.equal(mantencionesCsv.status, 200);
    assert.match(contenidoMantenciones, /Categoría;Laboratorio;Trabajo/);
    assert.match(contenidoMantenciones, /Mantención preventiva de prueba/);
    assert.doesNotMatch(contenidoMantenciones, /Falla otro tenant/);
  } finally {
    await prisma.registroMantencion.deleteMany({
      where: { tenantId: tenants[0].id },
    });
    await prisma.ticket.deleteMany({
      where: { tenantId: { in: tenants.map((tenant) => tenant.id) } },
    });
    await prisma.usuario.deleteMany({ where: { tenantId: tenants[0].id } });
    if (categoriaId !== null) {
      await prisma.categoriaMantencion.deleteMany({
        where: { tenantId: tenants[0].id },
      });
    }
    if (laboratorioId !== null) {
      await prisma.laboratorio.deleteMany({
        where: { tenantId: tenants[0].id },
      });
    }
    await prisma.tenant.deleteMany({
      where: { id: { in: tenants.map((tenant) => tenant.id) } },
    });
  }
});
