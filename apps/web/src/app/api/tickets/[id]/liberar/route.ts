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

// PATCH /api/tickets/[id]/liberar - Liberar ticket (quitar asignación)
export async function PATCH(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const ticketId = parseInt(params.id);

    console.log('📋 PATCH /api/tickets/[id]/liberar - Liberando ticket:', ticketId);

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

    // Obtener ID del técnico
    const tecnicoId = typeof decoded.id === 'string' ? decoded.id : String(decoded.id || '');
    const tecnicoNombre = typeof decoded.name === 'string' ? decoded.name :
                          typeof decoded.username === 'string' ? decoded.username :
                          'Técnico';

    console.log('👤 Técnico que libera:', tecnicoNombre, '(ID:', tecnicoId, ')');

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

    // Verificar que el ticket esté asignado al técnico que intenta liberarlo
    if (!ticket.asignadoA || ticket.asignadoA !== tecnicoId) {
      return NextResponse.json(
        { error: 'Solo puedes liberar tickets que estén asignados a ti' },
        { status: 403, headers: corsHeaders }
      );
    }

    // Verificar que el ticket no esté cerrado
    if (ticket.estado === 'CERRADO') {
      return NextResponse.json(
        { error: 'No se puede liberar un ticket cerrado' },
        { status: 400, headers: corsHeaders }
      );
    }

    // VALIDACIÓN COMPLETA: No permitir liberar si hay equipos con trabajo realizado
    const itemsEquipo = await prisma.ticketEquipoItem.findMany({
      where: { ticketId: ticketId },
    });

    // Verificar si todos están REPARADO
    const allItemsResolved = itemsEquipo.length > 0 &&
      itemsEquipo.every((item) => item.estado === 'REPARADO');

    if (allItemsResolved) {
      console.log(`❌ No se puede liberar: todos los equipos están REPARADO`);
      return NextResponse.json(
        { error: 'No se puede liberar un ticket con todos los equipos reparados. Debes cerrar el ticket.' },
        { status: 400, headers: corsHeaders }
      );
    }

    // Verificar si hay equipos EN_REVISION o REPARADO (cualquier trabajo en progreso o completado)
    const itemsConTrabajo = itemsEquipo.filter((item) =>
      item.estado === 'EN_REVISION' || item.estado === 'REPARADO'
    );

    if (itemsConTrabajo.length > 0) {
      const itemsEnRevision = itemsConTrabajo.filter(item => item.estado === 'EN_REVISION');
      const itemsReparados = itemsConTrabajo.filter(item => item.estado === 'REPARADO');

      let detalleError = 'No se puede liberar el ticket. ';
      const detalles = [];

      if (itemsEnRevision.length > 0) {
        detalles.push(`${itemsEnRevision.length} equipo(s) en reparación activa`);
      }
      if (itemsReparados.length > 0) {
        detalles.push(`${itemsReparados.length} equipo(s) ya reparado(s)`);
      }

      detalleError += detalles.join(' y ') + '. Debes terminar el trabajo completo o cerrar el ticket.';

      console.log(`❌ No se puede liberar: ${detalles.join(', ')}`);

      return NextResponse.json(
        {
          error: detalleError,
          equiposEnRevision: itemsEnRevision.length,
          equiposReparados: itemsReparados.length,
          equiposIds: itemsConTrabajo.map((item) => item.equipoId)
        },
        { status: 400, headers: corsHeaders }
      );
    }

    // Liberar el ticket
    const ticketActualizado = await prisma.ticket.update({
      where: { id: ticketId },
      data: {
        asignadoA: null,
        asignadoANombre: null,
        estado: 'PENDIENTE', // Volver a PENDIENTE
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
        mensaje: `${tecnicoNombre} liberó este ticket. Está disponible para que otro técnico lo tome.`,
      },
    });

    // Emitir evento de actualización para sincronización en tiempo real
    try {
      const { publishEvent } = await import('@/lib/realtime/publisher');
      await publishEvent('equipos-updated', {
        type: 'ticket-released',
        ticketId: ticketId,
      });
      console.log('📢 Evento publicado: ticket-released', ticketId);
    } catch (e) {
      console.warn('No se pudo publicar evento de actualización:', e);
    }

    console.log('✅ Ticket liberado exitosamente');
    return NextResponse.json(ticketActualizado, { headers: corsHeaders });
  } catch (error) {
    console.error('❌ Error al liberar ticket:', error);
    return NextResponse.json(
      { error: 'Error al liberar el ticket', details: error instanceof Error ? error.message : String(error) },
      { status: 500, headers: corsHeaders }
    );
  }
}
