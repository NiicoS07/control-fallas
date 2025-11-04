import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { decode } from 'next-auth/jwt';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'PATCH, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

// OPTIONS handler for CORS preflight
export async function OPTIONS() {
  return NextResponse.json({}, { headers: corsHeaders });
}

// PATCH /api/equipos_api/[id]/status - Actualizar estado del equipo
export async function PATCH(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    // Verificar token JWT
    const authHeader = req.headers.get('authorization');
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return NextResponse.json(
        { error: 'Token de autenticación requerido' },
        { status: 401, headers: corsHeaders }
      );
    }

    const token = authHeader.substring(7);

    const decoded = await decode({
      token: token,
      secret: process.env.NEXTAUTH_SECRET!,
    });

    if (!decoded) {
      return NextResponse.json(
        { error: 'Token inválido o expirado' },
        { status: 401, headers: corsHeaders }
      );
    }

    const equipoId = parseInt(params.id);
    const body = await req.json();
    const { estado } = body;

    if (!estado) {
      return NextResponse.json(
        { error: 'Estado requerido' },
        { status: 400, headers: corsHeaders }
      );
    }

    // Buscar el equipo actual
    const equipoActual = await prisma.equipo.findUnique({
      where: { id: equipoId },
    });

    if (!equipoActual) {
      return NextResponse.json(
        { error: 'Equipo no encontrado' },
        { status: 404, headers: corsHeaders }
      );
    }

    // Actualizar el estado del equipo
    const equipoActualizado = await prisma.equipo.update({
      where: { id: equipoId },
      data: { estado },
    });

    // Crear entrada en el historial del equipo
    const nombreUsuario = typeof decoded.name === 'string' ? decoded.name :
                         typeof decoded.username === 'string' ? decoded.username :
                         'técnico';

    await prisma.historialEquipo.create({
      data: {
        equipoId,
        accion: 'CAMBIO_ESTADO',
        detalle: `Estado cambiado por ${nombreUsuario} desde app móvil`,
        responsable: nombreUsuario,
        estadoAnterior: equipoActual.estado,
        estadoNuevo: estado,
      },
    });

    // Emitir evento de actualización para sincronización en tiempo real
    try {
      const { publishEvent } = await import('@/lib/realtime/publisher');
      await publishEvent('equipos-updated', {
        type: 'equipment-status-changed',
        equipoId,
        estadoAnterior: equipoActual.estado,
        estadoNuevo: estado,
      });
      console.log('📢 Evento publicado: equipment-status-changed', equipoId);
    } catch (e) {
      console.warn('No se pudo publicar evento de actualización:', e);
    }

    return NextResponse.json(
      {
        success: true,
        equipo: equipoActualizado,
      },
      { headers: corsHeaders }
    );
  } catch (error) {
    console.error('Error al actualizar estado del equipo:', error);
    return NextResponse.json(
      { error: 'Error al actualizar estado del equipo' },
      { status: 500, headers: corsHeaders }
    );
  }
}
