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

// PATCH /api/tickets/[id]/editar - Editar ticket (RF017)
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

    const ticketId = parseInt(params.id);

    // Obtener datos del body
    const body = await req.json();
    const { titulo, descripcion, itemsEquipo } = body;

    // Buscar el ticket
    const ticket = await prisma.ticket.findUnique({
      where: { id: ticketId },
      include: {
        itemsEquipo: true,
      },
    });

    if (!ticket) {
      return NextResponse.json(
        { error: 'Ticket no encontrado' },
        { status: 404, headers: corsHeaders }
      );
    }

    // RF017: Solo se puede editar si NO está cerrado o cancelado
    if (ticket.estado === 'CERRADO' || ticket.estado === 'CANCELADO') {
      return NextResponse.json(
        {
          error: 'No se pueden editar tickets cerrados o cancelados',
          estadoActual: ticket.estado
        },
        { status: 400, headers: corsHeaders }
      );
    }

    const nombreUsuario = typeof decoded.name === 'string' ? decoded.name :
                         typeof decoded.username === 'string' ? decoded.username :
                         'Usuario';

    // Actualizar el ticket
    const updateData: any = {};
    if (titulo !== undefined) updateData.titulo = titulo;
    if (descripcion !== undefined) updateData.descripcion = descripcion;

    const ticketActualizado = await prisma.ticket.update({
      where: { id: ticketId },
      data: updateData,
    });

    // Actualizar items de equipo si se proporcionan
    if (itemsEquipo && Array.isArray(itemsEquipo)) {
      for (const item of itemsEquipo) {
        if (item.id) {
          const updateItemData: any = {};

          if (item.descripcionFalla !== undefined) {
            updateItemData.descripcionFalla = item.descripcionFalla;
          }

          if (item.tipoFallaId !== undefined) {
            updateItemData.tipoFallaId = item.tipoFallaId;
          }

          await prisma.ticketEquipoItem.update({
            where: { id: item.id },
            data: updateItemData,
          });
        }
      }
    }

    // Agregar comentario de edición
    await prisma.comentarioTicket.create({
      data: {
        ticketId,
        autorId: String(decoded.credencialDocenteId || decoded.id || 'desktop'),
        autorNombre: nombreUsuario,
        autorTipo: 'PROFESOR',
        mensaje: `[Edición] Ticket actualizado por ${nombreUsuario}`,
      },
    });

    // Emitir evento de actualización para sincronización en tiempo real (RF034)
    try {
      const { publishEvent } = await import('@/lib/realtime/publisher');
      await publishEvent('equipos-updated', {
        type: 'ticket-updated',
        ticketId,
      });
      console.log('📢 Evento publicado: ticket-updated', ticketId);
    } catch (e) {
      console.warn('No se pudo publicar evento de actualización:', e);
    }

    // Obtener el ticket completo actualizado
    const ticketCompleto = await prisma.ticket.findUnique({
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
        success: true,
        message: 'Ticket actualizado correctamente',
        ticket: ticketCompleto,
      },
      { headers: corsHeaders }
    );
  } catch (error) {
    console.error('Error al editar ticket:', error);
    return NextResponse.json(
      { error: 'Error al editar ticket' },
      { status: 500, headers: corsHeaders }
    );
  }
}
