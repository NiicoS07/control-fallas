import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { decode } from 'next-auth/jwt';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

export async function OPTIONS() {
  return NextResponse.json({}, { headers: corsHeaders });
}

export async function POST(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const ticketId = parseInt(params.id);

    if (Number.isNaN(ticketId)) {
      return NextResponse.json(
        { error: 'ID de ticket invalido' },
        { status: 400, headers: corsHeaders }
      );
    }

    const authHeader = req.headers.get('authorization');
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return NextResponse.json(
        { error: 'Token de autenticacion requerido' },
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
        { error: 'Token invalido o expirado' },
        { status: 401, headers: corsHeaders }
      );
    }

    const body = await req.json();
    // Aceptar tanto 'mensaje' como 'content' para compatibilidad
    const mensaje = typeof body?.mensaje === 'string' ? body.mensaje.trim() :
                    typeof body?.content === 'string' ? body.content.trim() : '';

    if (!mensaje) {
      return NextResponse.json(
        { error: 'El comentario no puede estar vacio' },
        { status: 400, headers: corsHeaders }
      );
    }

    // Obtener el ticket para validar permisos
    const ticket = await prisma.ticket.findUnique({
      where: { id: ticketId },
    });

    if (!ticket) {
      return NextResponse.json(
        { error: 'Ticket no encontrado' },
        { status: 404, headers: corsHeaders }
      );
    }

    // Determinar si es técnico o docente
    const esCredencialDocente = !!decoded.credencialDocenteId;
    const esTecnico = !esCredencialDocente && decoded.rol === 'SOPORTE_TECNICO';

    let autorId: string;
    let autorNombre: string;
    let autorTipo: string;

    if (esCredencialDocente) {
      // Es un docente (Desktop app)
      autorId = typeof decoded.credencialDocenteId === 'string' ? decoded.credencialDocenteId :
                String(decoded.credencialDocenteId || '');
      autorNombre = typeof decoded.username === 'string' ? decoded.username :
                    typeof decoded.name === 'string' ? decoded.name :
                    'Docente';
      autorTipo = 'DOCENTE';

      // Validar que sea el docente que reportó el ticket
      if (ticket.reportadoPor !== autorId) {
        return NextResponse.json(
          { error: 'Solo el profesor que reportó el ticket puede escribir comentarios' },
          { status: 403, headers: corsHeaders }
        );
      }
    } else if (esTecnico) {
      // Es un técnico (Mobile app)
      autorId = typeof decoded.id === 'string' ? decoded.id : String(decoded.id || '');
      autorNombre = typeof decoded.name === 'string' ? decoded.name :
                    typeof decoded.username === 'string' ? decoded.username :
                    'Técnico';
      autorTipo = 'SOPORTE_TECNICO';

      // Validar que el ticket esté asignado a este técnico
      if (!ticket.asignadoA || ticket.asignadoA !== autorId) {
        return NextResponse.json(
          { error: 'Solo el técnico asignado puede escribir comentarios en este ticket' },
          { status: 403, headers: corsHeaders }
        );
      }
    } else {
      return NextResponse.json(
        { error: 'No tienes permisos para comentar en este ticket' },
        { status: 403, headers: corsHeaders }
      );
    }

    const comentario = await prisma.comentarioTicket.create({
      data: {
        ticketId,
        autorId,
        autorNombre,
        autorTipo,
        mensaje,
      },
    });

    // Publicar evento de tiempo real
    try {
      const { publishEvent } = await import('@/lib/realtime/publisher');
      await publishEvent('equipos-updated', {
        type: 'ticket-comment',
        ticketId,
        autorNombre,
        autorTipo,
        mensaje,
        comentarioId: comentario.id,
      });
    } catch (error) {
      console.warn('No se pudo notificar el comentario nuevo:', error);
    }

    // Enviar notificación push al destinatario
    try {
      const { sendNotificationToTopic } = await import('@/lib/firebase-admin');

      // Si el autor es técnico, notificar al profesor
      if (autorTipo === 'SOPORTE_TECNICO') {
        // Notificar al profesor que reportó el ticket
        if (ticket.reportadoPor) {
          await sendNotificationToTopic(
            `user-${ticket.reportadoPor}`, // Topic específico del usuario
            'Nuevo mensaje en tu ticket',
            `${autorNombre}: ${mensaje.substring(0, 100)}${mensaje.length > 100 ? '...' : ''}`,
            {
              ticketId: ticketId.toString(),
              type: 'new-comment',
              screen: 'ticket-chat',
            }
          );
          console.log('📱 Notificación push enviada al profesor:', ticket.reportadoPor);
        }
      }

      // Si el autor es profesor, notificar al técnico asignado
      if (autorTipo === 'DOCENTE' || autorTipo === 'PROFESOR') {
        if (ticket.asignadoA) {
          await sendNotificationToTopic(
            `user-${ticket.asignadoA}`, // Topic específico del técnico
            'Nuevo mensaje en ticket asignado',
            `${autorNombre}: ${mensaje.substring(0, 100)}${mensaje.length > 100 ? '...' : ''}`,
            {
              ticketId: ticketId.toString(),
              type: 'new-comment',
              screen: 'ticket-chat',
            }
          );
          console.log('📱 Notificación push enviada al técnico:', ticket.asignadoA);
        }
      }
    } catch (error) {
      console.warn('No se pudo enviar notificación push:', error);
      // No fallar si las notificaciones no están configuradas
    }

    return NextResponse.json(comentario, {
      status: 201,
      headers: corsHeaders,
    });
  } catch (error) {
    console.error('Error al crear comentario:', error);
    return NextResponse.json(
      { error: 'Error al crear el comentario' },
      { status: 500, headers: corsHeaders }
    );
  }
}
