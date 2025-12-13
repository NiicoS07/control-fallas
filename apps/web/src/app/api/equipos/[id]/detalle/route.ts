import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getServerSession } from 'next-auth';
import { decode } from 'next-auth/jwt';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

// OPTIONS handler for CORS preflight
export async function OPTIONS() {
  return NextResponse.json({}, { headers: corsHeaders });
}

// GET /api/equipos/[id]/detalle - Obtener información detallada de un equipo con su historial completo
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> | { id: string } }
) {
  try {
    // Pública: permitir acceso sin sesión para lectura de detalle

    const resolvedParams = params instanceof Promise ? await params : params;
    const equipoId = parseInt(resolvedParams.id);

    if (isNaN(equipoId)) {
      return NextResponse.json(
        { error: 'ID de equipo inválido' },
        { status: 400, headers: corsHeaders }
      );
    }

    // Obtener el equipo con toda su información relacionada
    const equipo = await prisma.equipo.findUnique({
      where: { id: equipoId },
      include: {
        tipo: { select: { id: true, nombre: true, icono: true } },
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
        { status: 404, headers: corsHeaders }
      );
    }

    // Extraer historial y tickets del equipo
    const historial = equipo.historial;
    const ticketItems = equipo.ticketItems;

    // Calcular estadísticas
    const estadisticas = {
      totalHistorial: historial.length,
      totalTickets: ticketItems.length,
      ticketsAbiertos: ticketItems.filter(
        (item) =>
          item.ticket.estado !== 'CERRADO' &&
          item.ticket.estado !== 'CANCELADO'
      ).length,
      ticketsCerrados: ticketItems.filter(
        (item) => item.ticket.estado === 'CERRADO'
      ).length,
      ticketsReparados: ticketItems.filter(
        (item) => item.ticket.estado === 'REPARADO'
      ).length,
      // Contar cambios de estado por tipo
      cambiosEstado: historial.filter(
        (h) => h.accion === 'CAMBIO_ESTADO' || h.accion === 'CAMBIO_ESTADO_TECNICO' || h.accion === 'CAMBIO_ESTADO_OPERATIVO'
      ).length,
      reparaciones: historial.filter(
        (h) =>
          h.accion === 'REPARACION' ||
          (h.estadoTecnicoNuevo === 'OK' && h.estadoTecnicoAnterior === 'EN_REPARACION')
      ).length,
      fallasReportadas: historial.filter(
        (h) => h.estadoTecnicoNuevo === 'FALLA_REPORTADA'
      ).length,
      ultimaAccion: historial[0]?.accion,
      ultimaFecha: historial[0]?.fecha,
    };

    // Devolver en el formato que espera el frontend (con historial y ticketItems dentro de equipo)
    return NextResponse.json({
      equipo: {
        ...equipo,
        historial,
        ticketItems,
      },
      estadisticas,
    }, { headers: corsHeaders });
  } catch (error) {
    console.error('Error al obtener detalle del equipo:', error);
    return NextResponse.json(
      { error: 'Error al obtener detalle del equipo' },
      { status: 500, headers: corsHeaders }
    );
  }
}
