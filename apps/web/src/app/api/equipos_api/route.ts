import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { EstadoOperativo, EstadoTecnico, RolEquipo } from "@prisma/client";
import { registrarAuditoria, obtenerInfoRequest } from "@/lib/audit";

// Opcional pero útil cuando hay dudas de runtime
export const runtime = "nodejs";

/* ========== GET: listado ========== */
export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const estadoOperativoParam = searchParams.get("estadoOperativo") as EstadoOperativo | null;
  const estadoTecnicoParam = searchParams.get("estadoTecnico") as EstadoTecnico | null;
  const incluirBaja = searchParams.get("incluirBaja") === "1";
  const laboratorioIdParam = searchParams.get("laboratorioId");
  const tipoParam = searchParams.get("tipo"); // Filtro por tipo (rol)

  const where: any = {};

  // Filtro por estado operativo
  if (estadoOperativoParam && Object.values(EstadoOperativo).includes(estadoOperativoParam)) {
    where.estadoOperativo = estadoOperativoParam;
  } else if (!incluirBaja) {
    // Por defecto: excluir DADO_BAJA
    where.estadoOperativo = { not: EstadoOperativo.DADO_BAJA };
  }

  // Filtro por estado técnico
  if (estadoTecnicoParam && Object.values(EstadoTecnico).includes(estadoTecnicoParam)) {
    where.estadoTecnico = estadoTecnicoParam;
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
      estadoOperativo: true,
      estadoTecnico: true,
      motivoBaja: true,
      fechaBaja: true,
      descripcion: true,
      rol: true,
      laboratorioId: true,
      aulaId: true,
      credencialDocenteId: true,
      tipo: { select: { nombre: true, icono: true } },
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
    estadoOperativo: equipo.estadoOperativo,
    estadoTecnico: equipo.estadoTecnico,
    motivoBaja: equipo.motivoBaja,
    fechaBaja: equipo.fechaBaja,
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

    // Por defecto: INACTIVO y OK (recién creado, sin asignar)
    const estadoOperativo: EstadoOperativo =
      Object.values(EstadoOperativo).includes(b?.estadoOperativo as EstadoOperativo)
        ? (b.estadoOperativo as EstadoOperativo)
        : EstadoOperativo.INACTIVO;

    const estadoTecnico: EstadoTecnico =
      Object.values(EstadoTecnico).includes(b?.estadoTecnico as EstadoTecnico)
        ? (b.estadoTecnico as EstadoTecnico)
        : EstadoTecnico.OK;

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
        estadoOperativo,
        estadoTecnico,
        rol,
        descripcion: b?.descripcion ?? null,
        laboratorioId,
        aulaId,
      },
      select: {
        id: true, tipoId: true, marcaId: true, modeloId: true,
        estadoOperativo: true, estadoTecnico: true, rol: true, descripcion: true,
        laboratorioId: true, aulaId: true,
      },
    });

    // Registrar en historial la creación del equipo
    try {
      await prisma.historialEquipo.create({
        data: {
          equipoId: nuevo.id,
          accion: "CREADO",
          detalle: `Equipo creado - Estado operativo: ${nuevo.estadoOperativo}, Estado técnico: ${nuevo.estadoTecnico}`,
          estadoOperativoNuevo: nuevo.estadoOperativo,
          estadoTecnicoNuevo: nuevo.estadoTecnico,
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
        estadoOperativo: nuevo.estadoOperativo,
        estadoTecnico: nuevo.estadoTecnico,
      });
      console.log('📢 Evento publicado: equipo-created', nuevo.id);
    } catch (e) {
      console.warn('No se pudo publicar evento de actualización:', e);
    }

    // Registrar auditoría
    const { ipAddress, userAgent } = obtenerInfoRequest(req);
    const ubicacion = laboratorioId ? `Laboratorio ID ${laboratorioId}` :
                     aulaId ? `Aula ID ${aulaId}` : 'Sin ubicación';
    await registrarAuditoria({
      accion: 'CREAR',
      entidad: 'Equipo',
      entidadId: nuevo.id,
      usuarioId: null, // No tenemos sesión en este endpoint
      usuarioNombre: 'Sistema',
      usuarioTipo: 'ADMIN',
      descripcion: `Equipo creado - Tipo ID: ${tipoId}, ${ubicacion}, Estado: ${estadoOperativo}/${estadoTecnico}`,
      metadata: {
        tipoId,
        estadoOperativo,
        estadoTecnico,
        rol,
        laboratorioId,
        aulaId,
      },
      ipAddress,
      userAgent,
    });

    return NextResponse.json(nuevo);
  } catch (e) {
    console.error("POST /api/equipos_api", e);
    return NextResponse.json({ error: "Error al registrar equipo" }, { status: 500 });
  }
}
