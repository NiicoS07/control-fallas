import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';

// GET /api/equipos/[id]/historial - Obtener historial de un equipo específico
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> | { id: string } }
) {
  try {
    const resolvedParams = params instanceof Promise ? await params : params;
    const equipoId = parseInt(resolvedParams.id);

    if (isNaN(equipoId)) {
      return NextResponse.json(
        { error: 'ID de equipo inválido' },
        { status: 400 }
      );
    }

    const historial = await prisma.historialEquipo.findMany({
      where: {
        equipoId,
      },
      orderBy: {
        fecha: 'desc', // Más recientes primero
      },
      take: 10, // Solo los últimos 10 registros
    });

    return NextResponse.json(historial);
  } catch (error) {
    console.error('Error al obtener historial del equipo:', error);
    return NextResponse.json(
      { error: 'Error al obtener historial' },
      { status: 500 }
    );
  }
}
