import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';

// Forzar que esta ruta siempre se ejecute dinámicamente (sin caché)
export const dynamic = 'force-dynamic';
export const revalidate = 0;

/**
 * GET /api/tickets/recientes
 * Obtiene los tickets más recientes (últimos 20)
 */
export async function GET() {
  try {
    const tickets = await prisma.ticket.findMany({
      take: 20,
      orderBy: {
        createdAt: 'desc',
      },
      include: {
        itemsEquipo: {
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
      },
    });

    // Formatear los datos para el frontend
    const ticketsFormateados = tickets.map((ticket) => {
      const primerItem = ticket.itemsEquipo[0];
      const equipoData = primerItem?.equipo;
      const cantidadEquipos = ticket.itemsEquipo.length;

      return {
        id: ticket.id,
        titulo: ticket.titulo,
        descripcion: ticket.descripcion,
        estado: ticket.estado,
        laboratorio: equipoData?.laboratorio
          ? `${equipoData.laboratorio.nombre}${equipoData.laboratorio.numero ? ` ${equipoData.laboratorio.numero}` : ''}`
          : 'Sin asignar',
        laboratorioId: equipoData?.laboratorio?.id,
        tipoEquipo: equipoData?.tipo?.nombre || 'Desconocido',
        tipoFalla: primerItem?.tipoFalla?.nombre || 'No especificado',
        cantidadEquipos,
        createdAt: ticket.createdAt,
        reportadoPor: ticket.reportadoPorNombre || 'Desconocido',
      };
    });

    // Retornar con headers de no-cache
    return NextResponse.json(ticketsFormateados, {
      headers: {
        'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
        'Pragma': 'no-cache',
        'Expires': '0',
      },
    });
  } catch (error) {
    console.error('Error al obtener tickets recientes:', error);
    return NextResponse.json(
      { error: 'Error al cargar las fallas recientes' },
      {
        status: 500,
        headers: {
          'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
          'Pragma': 'no-cache',
          'Expires': '0',
        },
      }
    );
  }
}
