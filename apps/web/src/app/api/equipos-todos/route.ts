import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getServerSession } from 'next-auth';

// GET /api/equipos-todos - Obtener TODOS los equipos del sistema
export async function GET(req: NextRequest) {
  try {
    const session = await getServerSession();

    if (!session?.user) {
      return NextResponse.json(
        { error: 'No autorizado' },
        { status: 401 }
      );
    }

    // Obtener TODOS los equipos (sin filtro)
    const todosLosEquipos = await prisma.equipo.findMany({
      select: {
        id: true,
        codigoQR: true,
        estadoOperativo: true,
        estadoTecnico: true,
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
        // Obtener historial
        historial: {
          select: {
            id: true,
            accion: true,
            fecha: true,
          },
          orderBy: {
            fecha: 'desc',
          },
          take: 1, // Solo la más reciente para mostrar en la lista
        },
        // Obtener tickets relacionados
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
    const equiposConEstadisticas = todosLosEquipos.map((equipo) => {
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
          ultimaFecha: ultimaAccion?.fecha,
          ticketsTotal,
          ticketsAbiertos,
        },
      };
    });

    return NextResponse.json(equiposConEstadisticas);
  } catch (error) {
    console.error('Error al obtener todos los equipos:', error);
    return NextResponse.json(
      { error: 'Error al obtener equipos' },
      { status: 500 }
    );
  }
}
