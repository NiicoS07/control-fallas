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

// PATCH /api/tickets/[id]/status - Actualizar estado del ticket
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
    const body = await req.json();
    const { status } = body;

    if (!status) {
      return NextResponse.json(
        { error: 'Estado requerido' },
        { status: 400, headers: corsHeaders }
      );
    }

    // Buscar el ticket actual
    const ticketActual = await prisma.ticket.findUnique({
      where: { id: ticketId },
    });

    if (!ticketActual) {
      return NextResponse.json(
        { error: 'Ticket no encontrado' },
        { status: 404, headers: corsHeaders }
      );
    }

    // Actualizar el estado del ticket
    const ticketActualizado = await prisma.ticket.update({
      where: { id: ticketId },
      data: { estado: status },
    });

    // Emitir evento de actualización para sincronización en tiempo real
    try {
      const { publishEvent } = await import('@/lib/realtime/publisher');
      await publishEvent('equipos-updated', {
        type: 'ticket-status-changed',
        ticketId,
        estadoAnterior: ticketActual.estado,
        estadoNuevo: status,
      });
      console.log('📢 Evento publicado: ticket-status-changed', ticketId);
    } catch (e) {
      console.warn('No se pudo publicar evento de actualización:', e);
    }

    return NextResponse.json(
      {
        success: true,
        ticket: ticketActualizado,
      },
      { headers: corsHeaders }
    );
  } catch (error) {
    console.error('Error al actualizar estado del ticket:', error);
    return NextResponse.json(
      { error: 'Error al actualizar estado del ticket' },
      { status: 500, headers: corsHeaders }
    );
  }
}
