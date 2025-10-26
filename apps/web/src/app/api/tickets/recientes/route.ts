import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';

/**
 * GET /api/tickets/recientes
 * Obtiene los tickets más recientes (últimos 10)
 */
export async function GET() {
  try {
    const tickets = await prisma.ticket.findMany({
      take: 10,
      orderBy: {
        createdAt: 'desc',
      },
      include: {
        equipos: {
          include: {
            equipo: {
              include: {
                laboratorio: {
                  select: {
                    id: true,
                    nombre: true,
                    numero: true,
                  },
                },
                tipo: {
                  select: {
                    nombre: true,
                  },
                },
              },
            },
            tipoFalla: {
              select: {
                nombre: true,
                descripcion: true,
              },
            },
          },
        },
        reportadoPor: {
          select: {
            id: true,
            nombre: true,
            apellido: true,
            email: true,
          },
        },
      },
    });

    // Formatear los datos para el frontend
    const ticketsFormateados = tickets.map((ticket) => {
      const primerEquipo = ticket.equipos[0];
      const equipoData = primerEquipo?.equipo;
      const cantidadEquipos = ticket.equipos.length;

      return {
        id: ticket.id,
        titulo: ticket.titulo,
        descripcion: ticket.descripcionGeneral,
        estado: ticket.estado,
        prioridad: ticket.prioridad,
        laboratorio: equipoData?.laboratorio
          ? `${equipoData.laboratorio.nombre}${equipoData.laboratorio.numero ? ` ${equipoData.laboratorio.numero}` : ''}`
          : 'Sin asignar',
        laboratorioId: equipoData?.laboratorio?.id,
        tipoEquipo: equipoData?.tipo?.nombre || 'Desconocido',
        tipoFalla: primerEquipo?.tipoFalla?.nombre || 'No especificado',
        cantidadEquipos,
        createdAt: ticket.createdAt,
        reportadoPor: ticket.reportadoPor
          ? `${ticket.reportadoPor.nombre} ${ticket.reportadoPor.apellido}`
          : 'Desconocido',
      };
    });

    return NextResponse.json(ticketsFormateados);
  } catch (error) {
    console.error('Error al obtener tickets recientes:', error);
    return NextResponse.json(
      { error: 'Error al cargar las fallas recientes' },
      { status: 500 }
    );
  }
}
