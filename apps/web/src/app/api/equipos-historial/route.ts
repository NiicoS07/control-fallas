import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getServerSession } from 'next-auth';

// GET /api/equipos-historial - Obtener equipos que han tenido fallas alguna vez
export async function GET(req: NextRequest) {
  try {
    const session = await getServerSession();

    if (!session?.user) {
      return NextResponse.json(
        { error: 'No autorizado' },
        { status: 401 }
      );
    }

    // Obtener todos los equipos que tienen historial (que han tenido cambios de estado)
    const equiposConHistorial = await prisma.equipo.findMany({
      where: {
        historial: {
          some: {}, // Equipos que tienen al menos una entrada en el historial
        },
      },
      select: {
        id: true,
        codigoQR: true,
        estado: true,
        rol: true,
        descripcion: true,
        tipo: {
          select: {
            id: true,
            nombre: true,
          },
        },
        marca: {
          select: {
            id: true,
            nombre: true,
          },
        },
        modelo: {
          select: {
            id: true,
            nombre: true,
          },
        },
        laboratorio: {
          select: {
            id: true,
            nombre: true,
            numero: true,
          },
        },
        aula: {
          select: {
            id: true,
            nombre: true,
            numero: true,
          },
        },
        credencialDocente: {
          select: {
            id: true,
            username: true,
            descripcion: true,
          },
        },
        // Contar cuántas entradas de historial tiene
        historial: {
          select: {
            id: true,
            accion: true,
            createdAt: true,
          },
          orderBy: {
            createdAt: 'desc',
          },
          take: 1, // Solo la más reciente para mostrar en la lista
        },
        // Contar tickets relacionados
        ticketItems: {
          select: {
            id: true,
            ticket: {
              select: {
                id: true,
                estado: true,
              },
            },
          },
        },
      },
      orderBy: {
        id: 'desc',
      },
    });

    // Calcular estadísticas para cada equipo
    const equiposConEstadisticas = equiposConHistorial.map((equipo) => {
      const totalHistorial = equipo.historial.length;
      const ultimaAccion = equipo.historial[0];
      const ticketsTotal = equipo.ticketItems.length;
      const ticketsAbiertos = equipo.ticketItems.filter(
        (item) => item.ticket.estado !== 'CERRADO' && item.ticket.estado !== 'CANCELADO'
      ).length;

      return {
        ...equipo,
        estadisticas: {
          totalHistorial,
          ultimaAccion: ultimaAccion?.accion,
          ultimaFecha: ultimaAccion?.createdAt,
          ticketsTotal,
          ticketsAbiertos,
        },
      };
    });

    return NextResponse.json(equiposConEstadisticas);
  } catch (error) {
    console.error('Error al obtener equipos con historial:', error);
    return NextResponse.json(
      { error: 'Error al obtener equipos con historial' },
      { status: 500 }
    );
  }
}
