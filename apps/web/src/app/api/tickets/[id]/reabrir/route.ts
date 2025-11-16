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

// POST /api/tickets/[id]/reabrir - Reabrir un ticket cerrado (RF029)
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

    // Obtener motivo opcional del body
    const body = await req.json().catch(() => ({}));
    const motivo = typeof body?.motivo === 'string' ? body.motivo.trim() : 'El problema persiste';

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

    // RF029: Solo se puede reabrir si está en estado CERRADO
    if (ticket.estado !== 'CERRADO') {
      return NextResponse.json(
        {
          error: 'Solo se pueden reabrir tickets en estado CERRADO',
          estadoActual: ticket.estado
        },
        { status: 400, headers: corsHeaders }
      );
    }

    const nombreUsuario = typeof decoded.name === 'string' ? decoded.name :
                         typeof decoded.username === 'string' ? decoded.username :
                         'Usuario';

    // Agregar comentario de reapertura
    await prisma.comentarioTicket.create({
      data: {
        ticketId,
        autorId: String(decoded.credencialDocenteId || decoded.id || 'desktop'),
        autorNombre: nombreUsuario,
        autorTipo: 'PROFESOR',
        mensaje: `[Reapertura] ${motivo}`,
      },
    });

    // Reabrir el ticket (vuelve a PENDIENTE)
    const ticketReabierto = await prisma.ticket.update({
      where: { id: ticketId },
      data: {
        estado: 'PENDIENTE',
        fechaCierre: null, // Quitar fecha de cierre
      },
    });

    // Obtener IDs de todos los equipos del ticket
    const equiposIds = ticket.itemsEquipo.map(item => item.equipoId);

    // Marcar equipos como FALLA_REPORTADA nuevamente
    // Solo actualizar los equipos que están en OK
    const equiposAActualizar = ticket.itemsEquipo.filter(
      item => item.equipo?.estadoTecnico === 'OK'
    );

    if (equiposAActualizar.length > 0) {
      // Actualizar equipos a FALLA_REPORTADA
      await prisma.equipo.updateMany({
        where: {
          id: {
            in: equiposAActualizar.map(item => item.equipoId),
          },
        },
        data: {
          estadoTecnico: 'FALLA_REPORTADA',
        },
      });

      // Crear entradas en el historial para los equipos que cambiaron de estado
      for (const item of equiposAActualizar) {
        await prisma.historialEquipo.create({
          data: {
            equipoId: item.equipoId,
            accion: 'CAMBIO_ESTADO_TECNICO',
            detalle: `Ticket #${ticketId} reabierto por ${nombreUsuario} - ${motivo}`,
            responsable: nombreUsuario,
            estadoTecnicoAnterior: 'OK',
            estadoTecnicoNuevo: 'FALLA_REPORTADA',
          },
        });
      }

      console.log(`✅ ${equiposAActualizar.length} equipos marcados como FALLA_REPORTADA al reabrir ticket #${ticketId}`);
    }

    // Emitir evento de actualización para sincronización en tiempo real (RF034)
    try {
      const { publishEvent } = await import('@/lib/realtime/publisher');
      await publishEvent('equipos-updated', {
        type: 'ticket-reopened',
        ticketId,
        equipoIds: equiposIds,
      });
      console.log('📢 Evento publicado: ticket-reopened', ticketId);
    } catch (e) {
      console.warn('No se pudo publicar evento de actualización:', e);
    }

    // Enviar notificación push a técnicos (opcional)
    try {
      const { sendPushNotification } = await import('@/lib/push-notifications');

      // Obtener todos los técnicos
      const tecnicos = await prisma.usuario.findMany({
        where: {
          rol: 'SOPORTE_TECNICO',
          fcmToken: { not: null },
        },
        select: { fcmToken: true },
      });

      for (const tecnico of tecnicos) {
        if (tecnico.fcmToken) {
          await sendPushNotification(
            tecnico.fcmToken,
            'Ticket reabierto',
            `${nombreUsuario} reabrió el ticket: ${ticket.titulo}`
          );
        }
      }
    } catch (e) {
      console.warn('No se pudo enviar notificación push:', e);
    }

    return NextResponse.json(
      {
        success: true,
        message: 'Ticket reabierto correctamente',
        ticket: ticketReabierto,
      },
      { headers: corsHeaders }
    );
  } catch (error) {
    console.error('Error al reabrir ticket:', error);
    return NextResponse.json(
      { error: 'Error al reabrir ticket' },
      { status: 500, headers: corsHeaders }
    );
  }
}
