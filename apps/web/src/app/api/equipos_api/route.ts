import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { EstadoEquipo, RolEquipo } from "@prisma/client";

// Opcional pero útil cuando hay dudas de runtime
export const runtime = "nodejs";

/* ========== GET: listado ========== */
export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const estadoParam = searchParams.get("estado") as EstadoEquipo | null;
  const estadosParam = searchParams.get("estados"); // Múltiples estados separados por coma
  const incluirBaja = searchParams.get("incluirBaja") === "1";
  const laboratorioIdParam = searchParams.get("laboratorioId");

  const where: any = {};

  // Filtro por múltiples estados
  if (estadosParam) {
    const estados = estadosParam.split(",").filter(e => Object.values(EstadoEquipo).includes(e as EstadoEquipo));
    if (estados.length > 0) {
      where.estado = { in: estados };
    }
  } else if (estadoParam) {
    where.estado = estadoParam;
  } else if (!incluirBaja) {
    // por defecto: excluir DADO_BAJA
    where.NOT = { estado: EstadoEquipo.DADO_BAJA };
  }

  // Filtro por laboratorioId
  if (laboratorioIdParam) {
    where.laboratorioId = Number(laboratorioIdParam);
  }

  const equipos = await prisma.equipo.findMany({
    where,
    select: {
      id: true,
      codigoQR: true,
      qrImpreso: true,
      qrImpresoFecha: true,
      estado: true,
      descripcion: true,
      rol: true,
      laboratorioId: true,
      aulaId: true,
      tipo: { select: { nombre: true } },
      marca: { select: { nombre: true } },
      modelo: { select: { nombre: true } },
    },
    orderBy: { id: "desc" },
    take: 500,
  });
  return NextResponse.json(equipos);
}


/* ========== POST: crear individual (opcional) ========== */
export async function POST(req: Request) {
  try {
    const b = await req.json().catch(() => ({}));
    const tipoId = Number(b?.tipoId) || null;
    if (!tipoId) return NextResponse.json({ error: "tipoId es requerido" }, { status: 400 });

    const estado: EstadoEquipo =
      Object.values(EstadoEquipo).includes(b?.estado as EstadoEquipo)
        ? (b.estado as EstadoEquipo)
        : EstadoEquipo.INACTIVO;

    let rol: RolEquipo | null = null;
    if (b?.rol && Object.values(RolEquipo).includes(b.rol as RolEquipo)) {
      rol = b.rol as RolEquipo;
    }

    const laboratorioId = b?.laboratorioId ? Number(b.laboratorioId) : null;
    const aulaId = b?.aulaId ? Number(b.aulaId) : null;
    if (laboratorioId && aulaId) {
      return NextResponse.json({ error: "laboratorioId y aulaId no pueden coexistir" }, { status: 400 });
    }

    const nuevo = await prisma.equipo.create({
      data: {
        tipoId,
        marcaId: b?.marcaId ? Number(b.marcaId) : null,
        modeloId: b?.modeloId ? Number(b.modeloId) : null,
        estado,
        rol,
        descripcion: b?.descripcion ?? null,
        laboratorioId,
        aulaId,
      },
      select: {
        id: true, tipoId: true, marcaId: true, modeloId: true,
        estado: true, rol: true, descripcion: true,
        laboratorioId: true, aulaId: true,
      },
    });

    // Registrar en historial la creación del equipo
    try {
      await prisma.historialEquipo.create({
        data: {
          equipoId: nuevo.id,
          accion: "CREADO",
          detalle: `Equipo creado con estado ${nuevo.estado}`,
          estadoNuevo: nuevo.estado,
          laboratorioNuevoId: nuevo.laboratorioId,
          aulaNuevoId: nuevo.aulaId,
        },
      });
    } catch (historialError) {
      console.error("Error al registrar creación en historial:", historialError);
      // No fallar la operación si falla el historial
    }

    return NextResponse.json(nuevo);
  } catch (e) {
    console.error("POST /api/equipos_api", e);
    return NextResponse.json({ error: "Error al registrar equipo" }, { status: 500 });
  }
}
