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

    // Verificar que el usuario actual sea el técnico asignado al ticket
    // Convertir ambos a string para comparación (soporta tanto IDs numéricos como CUIDs)
    const userId = String(decoded.id);
    const asignadoA = ticket.asignadoA ? String(ticket.asignadoA) : null;

    if (asignadoA && asignadoA !== userId) {
      console.log(`❌ Permiso denegado: userId=${userId}, asignadoA=${asignadoA}`);
      return NextResponse.json(
        { error: 'Solo el técnico asignado puede cerrar este ticket' },
        { status: 403, headers: corsHeaders }
      );
    }

    // VALIDACIÓN CRÍTICA: Verificar que TODOS los equipos estén REPARADO
    const allItemsResolved = ticket.itemsEquipo.length > 0 &&
      ticket.itemsEquipo.every((item) => item.estado === 'REPARADO');

    if (!allItemsResolved) {
      const itemsPendientes = ticket.itemsEquipo.filter(item => item.estado !== 'REPARADO');
      console.log(`❌ No se puede cerrar: ${itemsPendientes.length} equipos sin reparar`);

      return NextResponse.json(
        {
          error: 'No se puede cerrar el ticket. Todos los equipos deben estar reparados.',
          equiposPendientes: itemsPendientes.length,
          estadosActuales: ticket.itemsEquipo.map(item => ({
            equipoId: item.equipoId,
            estado: item.estado
          }))
        },
        { status: 400, headers: corsHeaders }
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

    // Marcar todos los equipos del ticket con estadoTecnico OK (solo los que están en REPARADO)
    const nombreUsuario = typeof decoded.name === 'string' ? decoded.name :
                         typeof decoded.username === 'string' ? decoded.username :
                         'técnico';

    // Obtener IDs de todos los equipos del ticket para el evento
    const equiposIds = ticket.itemsEquipo.map(item => item.equipoId);

    // Filtrar solo equipos que están en REPARADO para pasarlos a OK
    // (Equipos en otros estados se mantienen sin cambios)
    const equiposAActualizar = ticket.itemsEquipo.filter(
      item => item.equipo?.estadoTecnico === 'REPARADO'
    );

    if (equiposAActualizar.length > 0) {
      // Actualizar solo los equipos REPARADOS a OK
      await prisma.equipo.updateMany({
        where: {
          id: {
            in: equiposAActualizar.map(item => item.equipoId),
          },
        },
        data: {
          estadoTecnico: 'OK',
        },
      });

      // Crear entradas en el historial solo para los equipos que cambiaron de estado
      for (const item of equiposAActualizar) {
        await prisma.historialEquipo.create({
          data: {
            equipoId: item.equipoId,
            accion: 'CAMBIO_ESTADO_TECNICO',
            detalle: `Ticket #${ticketId} cerrado por ${nombreUsuario} - Equipo reparado`,
            responsable: nombreUsuario,
            estadoTecnicoAnterior: 'REPARADO',
            estadoTecnicoNuevo: 'OK',
          },
        });
      }

      console.log(`✅ ${equiposAActualizar.length} equipos REPARADOS actualizados a OK al cerrar ticket #${ticketId}`);
    } else {
      console.log(`ℹ️ No hay equipos en estado REPARADO en el ticket #${ticketId}`);
    }

    // Emitir eventos de actualización para sincronización en tiempo real
    try {
      const { publishTicketEvent } = await import('@/lib/realtime/publisher');

      // Evento para actualizar tickets en todas las apps
      await publishTicketEvent({
        type: 'ticket-closed',
        ticketId,
        equipoIds: equiposIds,
      });

      console.log('📢 Eventos publicados: ticket-closed para ticket', ticketId);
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
