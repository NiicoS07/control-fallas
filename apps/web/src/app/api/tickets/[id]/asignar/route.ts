import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { decode } from 'next-auth/jwt';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, PATCH, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

export async function OPTIONS() {
  return NextResponse.json({}, { headers: corsHeaders });
}

// PATCH /api/tickets/[id]/asignar - Asignar ticket a un técnico (tomar ticket)
export async function PATCH(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const ticketId = parseInt(params.id);

    console.log('📋 PATCH /api/tickets/[id]/asignar - Asignando ticket:', ticketId);

    // Verificar autenticación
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

    // Obtener ID y nombre del técnico
    const tecnicoId = typeof decoded.id === 'string' ? decoded.id : String(decoded.id || '');
    const tecnicoNombre = typeof decoded.name === 'string' ? decoded.name :
                          typeof decoded.username === 'string' ? decoded.username :
                          'Técnico';

    console.log('👤 Técnico que asigna:', tecnicoNombre, '(ID:', tecnicoId, ')');

    // Verificar que el ticket existe
    const ticket = await prisma.ticket.findUnique({
      where: { id: ticketId },
    });

    if (!ticket) {
      return NextResponse.json(
        { error: 'Ticket no encontrado' },
        { status: 404, headers: corsHeaders }
      );
    }

    // Verificar que el ticket no esté cerrado o cancelado
    if (ticket.estado === 'CERRADO' || ticket.estado === 'CANCELADO') {
      return NextResponse.json(
        { error: 'No se puede asignar un ticket cerrado o cancelado' },
        { status: 400, headers: corsHeaders }
      );
    }

    // VALIDACIÓN: Verificar que el ticket no esté ya asignado a otro técnico (evitar race condition)
    if (ticket.asignadoA && ticket.asignadoA !== tecnicoId) {
      console.log(`⚠️ Race condition detectada: Ticket ${ticketId} ya asignado a ${ticket.asignadoANombre}`);
      return NextResponse.json(
        {
          error: 'Este ticket ya está asignado a otro técnico. Intenta con otro ticket disponible.',
          asignadoA: ticket.asignadoANombre,
          ticketId: ticketId
        },
        { status: 409, headers: corsHeaders } // 409 Conflict
      );
    }

    // Si ya está asignado al mismo técnico, no hacer nada (idempotencia)
    if (ticket.asignadoA === tecnicoId) {
      console.log(`ℹ️ Ticket ${ticketId} ya estaba asignado a ${tecnicoNombre}, operación idempotente`);
      const ticketExistente = await prisma.ticket.findUnique({
        where: { id: ticketId },
        include: {
          itemsEquipo: {
            include: {
              equipo: {
                include: {
                  tipo: true,
                  marca: true,
                  modelo: true,
                },
              },
              tipoFalla: true,
            },
          },
          comentarios: {
            orderBy: { createdAt: 'desc' },
          },
        },
      });

      return NextResponse.json(
        {
          message: 'El ticket ya estaba asignado a ti',
          ticket: ticketExistente,
          alreadyAssigned: true
        },
        { headers: corsHeaders }
      );
    }

    // Asignar el ticket
    const ticketActualizado = await prisma.ticket.update({
      where: { id: ticketId },
      data: {
        asignadoA: tecnicoId,
        asignadoANombre: tecnicoNombre,
        estado: 'EN_REVISION', // Cambiar de PENDIENTE a EN_REVISION
      },
      include: {
        itemsEquipo: {
          include: {
            equipo: {
              include: {
                tipo: true,
                marca: true,
                modelo: true,
              },
            },
            tipoFalla: true,
          },
        },
        comentarios: {
          orderBy: { createdAt: 'desc' },
        },
      },
    });

    // Crear comentario de auditoría
    await prisma.comentarioTicket.create({
      data: {
        ticketId: ticketId,
        autorId: tecnicoId,
        autorNombre: tecnicoNombre,
        autorTipo: 'SOPORTE_TECNICO',
        mensaje: `${tecnicoNombre} tomó este ticket y comenzó a trabajar en él.`,
      },
    });

    // Emitir evento de actualización para sincronización en tiempo real
    try {
      const { publishEvent } = await import('@/lib/realtime/publisher');
      await publishEvent('equipos-updated', {
        type: 'ticket-assigned',
        ticketId: ticketId,
        asignadoA: tecnicoId,
        asignadoANombre: tecnicoNombre,
      });
      console.log('📢 Evento publicado: ticket-assigned', ticketId);
    } catch (e) {
      console.warn('No se pudo publicar evento de actualización:', e);
    }

    // Enviar notificación push al profesor que reportó el ticket
    try {
      const { sendNotificationToTopic } = await import('@/lib/firebase-admin');

      if (ticket.reportadoPor) {
        await sendNotificationToTopic(
          `user-${ticket.reportadoPor}`, // Topic del profesor
          'Ticket Asignado',
          `${tecnicoNombre} ha tomado tu ticket. Ya puedes enviar mensajes en el chat.`,
          {
            ticketId: ticketId.toString(),
            type: 'ticket-assigned',
            screen: 'ticket-detail',
          }
        );
        console.log('📱 Notificación push enviada al profesor:', ticket.reportadoPor);
      }
    } catch (error) {
      console.warn('No se pudo enviar notificación push al profesor:', error);
      // No fallar si las notificaciones no están configuradas
    }

    console.log('✅ Ticket asignado exitosamente a:', tecnicoNombre);
    return NextResponse.json(ticketActualizado, { headers: corsHeaders });
  } catch (error) {
    console.error('❌ Error al asignar ticket:', error);
    return NextResponse.json(
      { error: 'Error al asignar el ticket', details: error instanceof Error ? error.message : String(error) },
      { status: 500, headers: corsHeaders }
    );
  }
}
