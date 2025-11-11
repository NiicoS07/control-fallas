import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

// GET /api/equipos_api/qr/:code - Buscar equipo por código QR
export async function GET(
  _: Request,
  { params }: { params: Promise<{ code: string }> | { code: string } }
) {
  const resolvedParams = params instanceof Promise ? await params : params;
  const code = resolvedParams.code;

  if (!code) {
    return NextResponse.json(
      { error: "Código QR requerido" },
      { status: 400 }
    );
  }

  try {
    // Buscar equipo por código QR
    const equipo = await prisma.equipo.findFirst({
      where: { codigoQR: code },
      select: {
        id: true,
        codigoQR: true,
        qrImpreso: true,
        qrImpresoFecha: true,
        estadoOperativo: true,
        estadoTecnico: true,
        descripcion: true,
        rol: true,
        laboratorioId: true,
        aulaId: true,
        credencialDocenteId: true,
        tipoId: true,
        marcaId: true,
        modeloId: true,
        tipo: { select: { id: true, nombre: true } },
        marca: { select: { id: true, nombre: true } },
        modelo: { select: { id: true, nombre: true } },
        credencialDocente: {
          select: {
            id: true,
            username: true,
          },
        },
        laboratorio: {
          select: {
            id: true,
            nombre: true,
            pisoId: true,
            piso: {
              select: {
                id: true,
                numero: true,
              },
            },
          },
        },
        aula: {
          select: {
            id: true,
            nombre: true,
            pisoId: true,
            piso: {
              select: {
                id: true,
                numero: true,
              },
            },
          },
        },
        ticketItems: {
          select: {
            ticket: {
              select: {
                id: true,
                titulo: true,
                estado: true,
                fechaReporte: true,
              },
            },
          },
          orderBy: {
            ticket: {
              fechaReporte: "desc",
            },
          },
          take: 10,
        },
      },
    });

    if (!equipo) {
      return NextResponse.json(
        { error: "Equipo no encontrado con ese código QR" },
        { status: 404 }
      );
    }

    // Formatear la respuesta
    const response = {
      ...equipo,
      ubicacion: {
        aula: equipo.aula || null,
        laboratorio: equipo.laboratorio || null,
        piso: equipo.laboratorio?.piso || equipo.aula?.piso || null,
      },
      historialTickets: equipo.ticketItems.map((item) => item.ticket),
    };

    return NextResponse.json(response);
  } catch (error) {
    console.error("Error al buscar equipo por QR:", error);
    return NextResponse.json(
      { error: "Error interno del servidor" },
      { status: 500 }
    );
  }
}
