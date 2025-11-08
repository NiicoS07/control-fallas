import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { decode } from 'next-auth/jwt';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

// OPTIONS handler for CORS preflight
export async function OPTIONS() {
  return NextResponse.json({}, { headers: corsHeaders });
}

// POST /api/tickets/[id]/close - Cerrar ticket y marcar equipos como activos
export async function POST(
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

    const ticketId = parseInt(params.id);

    // Obtener comentario opcional del body
    const body = await req.json().catch(() => ({}));
    const comentario = typeof body?.comentario === 'string' ? body.comentario.trim() :
                      typeof body?.comment === 'string' ? body.comment.trim() : '';

    // Buscar el ticket con sus equipos
    const ticket = await prisma.ticket.findUnique({
      where: { id: ticketId },
      include: {
        itemsEquipo: {
          include: {
            equipo: true,
          },
        },
      },
    });

    if (!ticket) {
      return NextResponse.json(
        { error: 'Ticket no encontrado' },
        { status: 404, headers: corsHeaders }
      );
    }

    // Si hay comentario, guardarlo antes de cerrar
    if (comentario) {
      const autorId = typeof decoded.credencialDocenteId === 'string' ? decoded.credencialDocenteId :
                      typeof decoded.id === 'string' ? decoded.id :
                      String(decoded.id || 'desktop');
      const autorNombre = typeof decoded.username === 'string' ? decoded.username :
                         typeof decoded.name === 'string' ? decoded.name :
                         'Técnico';

      await prisma.comentarioTicket.create({
        data: {
          ticketId,
          autorId,
          autorNombre,
          autorTipo: 'TECNICO',
          mensaje: `[Cierre] ${comentario}`,
        },
      });
    }

    // Cerrar el ticket
    const ticketCerrado = await prisma.ticket.update({
      where: { id: ticketId },
      data: {
        estado: 'CERRADO',
        fechaCierre: new Date(),
      },
    });

    // Marcar todos los equipos del ticket como ACTIVO (solo los que no lo estén ya)
    const nombreUsuario = typeof decoded.name === 'string' ? decoded.name :
                         typeof decoded.username === 'string' ? decoded.username :
                         'técnico';

    // Obtener IDs de todos los equipos del ticket para el evento
    const equiposIds = ticket.itemsEquipo.map(item => item.equipoId);

    // Filtrar solo equipos que NO están en ACTIVO para evitar duplicados en historial
    const equiposAActualizar = ticket.itemsEquipo.filter(
      item => item.equipo?.estado !== 'ACTIVO'
    );

    if (equiposAActualizar.length > 0) {
      // Actualizar solo los equipos que realmente necesitan cambio
      await prisma.equipo.updateMany({
        where: {
          id: {
            in: equiposAActualizar.map(item => item.equipoId),
          },
        },
        data: {
          estado: 'ACTIVO',
        },
      });

      // Crear entradas en el historial solo para los equipos que cambiaron de estado
      for (const item of equiposAActualizar) {
        const estadoAnterior = item.equipo?.estado || 'EN_REPARACION';

        await prisma.historialEquipo.create({
          data: {
            equipoId: item.equipoId,
            accion: 'CAMBIO_ESTADO',
            detalle: `Ticket #${ticketId} cerrado por ${nombreUsuario} - Equipo reactivado`,
            responsable: nombreUsuario,
            estadoAnterior,
            estadoNuevo: 'ACTIVO',
          },
        });
      }

      console.log(`✅ ${equiposAActualizar.length} equipos actualizados a ACTIVO al cerrar ticket #${ticketId}`);
    } else {
      console.log(`ℹ️ Todos los equipos del ticket #${ticketId} ya estaban ACTIVO, no se registró cambio`);
    }

    // Emitir evento de actualización para sincronización en tiempo real
    try {
      const { publishEvent } = await import('@/lib/realtime/publisher');
      await publishEvent('equipos-updated', {
        type: 'ticket-closed',
        ticketId,
        equiposIds,
      });
      console.log('📢 Evento publicado: ticket-closed', ticketId);
    } catch (e) {
      console.warn('No se pudo publicar evento de actualización:', e);
    }

    return NextResponse.json(
      {
        success: true,
        message: 'Ticket cerrado correctamente',
        ticket: ticketCerrado,
      },
      { headers: corsHeaders }
    );
  } catch (error) {
    console.error('Error al cerrar ticket:', error);
    return NextResponse.json(
      { error: 'Error al cerrar ticket' },
      { status: 500, headers: corsHeaders }
    );
  }
}
