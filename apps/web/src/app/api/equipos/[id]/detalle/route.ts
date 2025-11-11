import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getServerSession } from 'next-auth';

// GET /api/equipos/[id]/detalle - Obtener información detallada de un equipo con su historial completo
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> | { id: string } }
) {
  try {
    const session = await getServerSession();

    if (!session?.user) {
      return NextResponse.json(
        { error: 'No autorizado' },
        { status: 401 }
      );
    }

    const resolvedParams = params instanceof Promise ? await params : params;
    const equipoId = parseInt(resolvedParams.id);

    if (isNaN(equipoId)) {
      return NextResponse.json(
        { error: 'ID de equipo inválido' },
        { status: 400 }
      );
    }

    // Obtener el equipo con toda su información relacionada
    const equipo = await prisma.equipo.findUnique({
      where: { id: equipoId },
      include: {
        tipo: true,
        marca: true,
        modelo: true,
        laboratorio: {
          include: {
            piso: {
              select: {
                id: true,
                nombre: true,
              },
            },
          },
        },
        aula: {
          include: {
            piso: {
              select: {
                id: true,
                nombre: true,
              },
            },
          },
        },
        credencialDocente: {
          select: {
            id: true,
            username: true,
            descripcion: true,
          },
        },
        // Historial completo ordenado por fecha
        historial: {
          orderBy: {
            fecha: 'desc',
          },
        },
        // Tickets relacionados
        ticketItems: {
          include: {
            ticket: {
              include: {
                comentarios: {
                  orderBy: {
                    createdAt: 'desc',
                  },
                  take: 3, // Últimos 3 comentarios por ticket
                },
              },
            },
            tipoFalla: true,
          },
          orderBy: {
            createdAt: 'desc',
          },
        },
      },
    });

    if (!equipo) {
      return NextResponse.json(
        { error: 'Equipo no encontrado' },
        { status: 404 }
      );
    }

    // Calcular estadísticas
    const estadisticas = {
      totalHistorial: equipo.historial.length,
      totalTickets: equipo.ticketItems.length,
      ticketsAbiertos: equipo.ticketItems.filter(
        (item) =>
          item.ticket.estado !== 'CERRADO' &&
          item.ticket.estado !== 'CANCELADO'
      ).length,
      ticketsCerrados: equipo.ticketItems.filter(
        (item) => item.ticket.estado === 'CERRADO'
      ).length,
      // Contar cambios de estado por tipo
      cambiosEstado: equipo.historial.filter(
        (h) => h.accion === 'CAMBIO_ESTADO' || h.accion === 'CAMBIO_ESTADO_TECNICO' || h.accion === 'CAMBIO_ESTADO_OPERATIVO'
      ).length,
      reparaciones: equipo.historial.filter(
        (h) =>
          h.accion === 'REPARACION' ||
          (h.estadoTecnicoNuevo === 'OK' && h.estadoTecnicoAnterior === 'EN_REPARACION')
      ).length,
      fallasReportadas: equipo.historial.filter(
        (h) => h.estadoTecnicoNuevo === 'FALLA_REPORTADA'
      ).length,
    };

    return NextResponse.json({
      equipo,
      estadisticas,
    });
  } catch (error) {
    console.error('Error al obtener detalle del equipo:', error);
    return NextResponse.json(
      { error: 'Error al obtener detalle del equipo' },
      { status: 500 }
    );
  }
}
