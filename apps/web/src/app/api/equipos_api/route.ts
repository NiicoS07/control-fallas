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
  const tipoParam = searchParams.get("tipo"); // Filtro por tipo (rol)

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

  // Filtro por tipo (rol)
  if (tipoParam && Object.values(RolEquipo).includes(tipoParam as RolEquipo)) {
    where.rol = tipoParam as RolEquipo;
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
      credencialDocenteId: true,
      tipo: { select: { nombre: true } },
      marca: { select: { nombre: true } },
      modelo: { select: { nombre: true } },
      laboratorio: {
        select: {
          id: true,
          nombre: true
        }
      },
      aula: {
        select: {
          id: true,
          nombre: true
        }
      },
      credencialDocente: {
        select: {
          id: true,
          username: true,
        },
      },
    },
    orderBy: { id: "desc" },
    take: 500,
  });

  // Mapear los datos para que coincidan con el tipo esperado por el frontend
  const equiposMapeados = equipos.map(equipo => ({
    id: equipo.id,
    nombre: equipo.tipo?.nombre || 'Equipo',
    tipoEquipo: equipo.tipo?.nombre || '',
    laboratorioNombre: equipo.laboratorio?.nombre || '',
    laboratorioId: equipo.laboratorioId?.toString() || '',
    credencialDocenteId: equipo.credencialDocenteId,
    credencialDocente: equipo.credencialDocente,
    codigoQR: equipo.codigoQR,
    qrImpreso: equipo.qrImpreso,
    qrImpresoFecha: equipo.qrImpresoFecha,
    estado: equipo.estado,
    descripcion: equipo.descripcion,
    rol: equipo.rol,
    aulaId: equipo.aulaId,
    tipo: equipo.tipo,
    marca: equipo.marca,
    modelo: equipo.modelo,
    laboratorio: equipo.laboratorio,
    aula: equipo.aula,
  }));

  return NextResponse.json(equiposMapeados);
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

    // Emitir evento de actualización para sincronización en tiempo real
    try {
      const { publishEvent } = await import('@/lib/realtime/publisher');
      await publishEvent('equipos-updated', {
        type: 'equipo-created',
        equipoId: nuevo.id,
        laboratorioId: nuevo.laboratorioId,
        aulaId: nuevo.aulaId,
        estado: nuevo.estado,
      });
      console.log('📢 Evento publicado: equipo-created', nuevo.id);
    } catch (e) {
      console.warn('No se pudo publicar evento de actualización:', e);
    }

    return NextResponse.json(nuevo);
  } catch (e) {
    console.error("POST /api/equipos_api", e);
    return NextResponse.json({ error: "Error al registrar equipo" }, { status: 500 });
  }
}
