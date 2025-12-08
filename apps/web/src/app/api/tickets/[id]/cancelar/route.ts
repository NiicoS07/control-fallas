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

// PATCH /api/tickets/[id]/cancelar - Cancelar ticket (solo si está PENDIENTE)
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

    // Obtener motivo opcional del body
    const body = await req.json().catch(() => ({}));
    const motivo = typeof body?.motivo === 'string' ? body.motivo.trim() : 'Cancelado por el usuario';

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

    // VALIDACIÓN REFORZADA: No permitir cancelar si el ticket ya está asignado a un técnico
    // (Verificar PRIMERO antes del estado, porque es más restrictivo)
    if (ticket.asignadoA) {
      console.log(`❌ Intento de cancelar ticket asignado a ${ticket.asignadoANombre}`);
      return NextResponse.json(
        {
          error: 'No se puede cancelar un ticket que ya está asignado a un técnico. El técnico debe liberar el ticket primero.',
          asignadoA: ticket.asignadoANombre,
          ticketId: ticketId,
          estadoActual: ticket.estado
        },
        { status: 400, headers: corsHeaders }
      );
    }

    // RF016: Solo se puede cancelar si está en estado PENDIENTE (sin asignar)
    if (ticket.estado !== 'PENDIENTE') {
      console.log(`❌ Intento de cancelar ticket en estado ${ticket.estado}`);
      return NextResponse.json(
        {
          error: `Solo se pueden cancelar tickets en estado PENDIENTE sin asignar. Estado actual: ${ticket.estado}`,
          estadoActual: ticket.estado
        },
        { status: 400, headers: corsHeaders }
      );
    }

    // Opcional: Verificar que el usuario sea el que reportó el ticket
    // (Comentado por ahora, puedes descomentarlo si quieres esta validación)
    /*
    const usuarioId = typeof decoded.credencialDocenteId === 'string' ? decoded.credencialDocenteId :
                      typeof decoded.id === 'string' ? decoded.id :
                      String(decoded.id || '');

    if (ticket.reportadoPor !== usuarioId && decoded.rol !== 'ADMIN' && decoded.rol !== 'SOPORTE_TECNICO') {
      return NextResponse.json(
        { error: 'No tienes permiso para cancelar este ticket' },
        { status: 403, headers: corsHeaders }
      );
    }
    */

    const nombreUsuario = typeof decoded.name === 'string' ? decoded.name :
                         typeof decoded.username === 'string' ? decoded.username :
                         'Usuario';

    // Agregar comentario de cancelación
    await prisma.comentarioTicket.create({
      data: {
        ticketId,
        autorId: String(decoded.credencialDocenteId || decoded.id || 'desktop'),
        autorNombre: nombreUsuario,
        autorTipo: 'PROFESOR',
        mensaje: `[Cancelación] ${motivo}`,
      },
    });

    // Cancelar el ticket
    const ticketCancelado = await prisma.ticket.update({
      where: { id: ticketId },
      data: {
        estado: 'CANCELADO',
        fechaCierre: new Date(),
      },
    });

    // Obtener IDs de todos los equipos del ticket
    const equiposIds = ticket.itemsEquipo.map(item => item.equipoId);

    // CORRECCIÓN: Revertir TODOS los equipos del ticket a OK
    // Incluye: FALLA_REPORTADA, EN_REPARACION y REPARADO
    const equiposARevertir = ticket.itemsEquipo.filter(
      item => ['FALLA_REPORTADA', 'EN_REPARACION', 'REPARADO'].includes(item.equipo?.estadoTecnico || '')
    );

    if (equiposARevertir.length > 0) {
      // Actualizar TODOS los equipos afectados a OK
      await prisma.equipo.updateMany({
        where: {
          id: {
            in: equiposARevertir.map(item => item.equipoId),
          },
        },
        data: {
          estadoTecnico: 'OK',
        },
      });

      // Crear entradas en el historial para los equipos que cambiaron de estado
      for (const item of equiposARevertir) {
        const estadoAnterior = item.equipo?.estadoTecnico || 'DESCONOCIDO';
        await prisma.historialEquipo.create({
          data: {
            equipoId: item.equipoId,
            accion: 'CAMBIO_ESTADO_TECNICO',
            detalle: `Ticket #${ticketId} cancelado por ${nombreUsuario} - Equipo revertido a OK`,
            responsable: nombreUsuario,
            estadoTecnicoAnterior: estadoAnterior,
            estadoTecnicoNuevo: 'OK',
          },
        });
      }

      console.log(`✅ ${equiposARevertir.length} equipos revertidos a OK al cancelar ticket #${ticketId} (desde estados: FALLA_REPORTADA, EN_REPARACION, REPARADO)`);
    } else {
      console.log(`ℹ️ No hay equipos con estados de falla en el ticket #${ticketId}`);
    }

    // Emitir evento de actualización para sincronización en tiempo real (RF034)
    try {
      const { publishEvent } = await import('@/lib/realtime/publisher');
      await publishEvent('equipos-updated', {
        type: 'ticket-cancelled',
        ticketId,
        equipoIds: equiposIds,
      });
      console.log('📢 Evento publicado: ticket-cancelled', ticketId);
    } catch (e) {
      console.warn('No se pudo publicar evento de actualización:', e);
    }

    return NextResponse.json(
      {
        success: true,
        message: 'Ticket cancelado correctamente',
        ticket: ticketCancelado,
      },
      { headers: corsHeaders }
    );
  } catch (error) {
    console.error('Error al cancelar ticket:', error);
    return NextResponse.json(
      { error: 'Error al cancelar ticket' },
      { status: 500, headers: corsHeaders }
    );
  }
}
