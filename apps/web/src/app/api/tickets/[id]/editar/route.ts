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
    const { titulo, descripcion, itemsEquipo, equiposAAgregar, itemsARemover } = body;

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

    // NUEVO: Eliminar items de equipo (revertir a OK)
    if (itemsARemover && Array.isArray(itemsARemover) && itemsARemover.length > 0) {
      console.log(`🗑️ Removiendo ${itemsARemover.length} equipos del ticket #${ticketId}`);

      // Obtener los items que se van a remover para revertir el estado de los equipos
      const itemsParaRemover = await prisma.ticketEquipoItem.findMany({
        where: {
          id: { in: itemsARemover },
          ticketId: ticketId, // Verificar que pertenezcan a este ticket
        },
        include: {
          equipo: true,
        },
      });

      // Revertir equipos a estado OK
      for (const item of itemsParaRemover) {
        await prisma.equipo.update({
          where: { id: item.equipoId },
          data: { estadoTecnico: 'OK' },
        });

        // Crear entrada en el historial del equipo
        await prisma.historialEquipo.create({
          data: {
            equipoId: item.equipoId,
            accion: 'CAMBIO_ESTADO_TECNICO',
            detalle: `Equipo removido del ticket #${ticketId} por ${nombreUsuario} - Revertido a OK`,
            responsable: nombreUsuario,
            estadoTecnicoAnterior: item.equipo?.estadoTecnico || 'FALLA_REPORTADA',
            estadoTecnicoNuevo: 'OK',
          },
        });

        console.log(`✅ Equipo #${item.equipoId} revertido a OK`);
      }

      // Eliminar los items del ticket
      await prisma.ticketEquipoItem.deleteMany({
        where: {
          id: { in: itemsARemover },
          ticketId: ticketId,
        },
      });

      console.log(`✅ ${itemsParaRemover.length} items removidos del ticket`);
    }

    // NUEVO: Agregar nuevos equipos al ticket (marcar como FALLA_REPORTADA)
    if (equiposAAgregar && Array.isArray(equiposAAgregar) && equiposAAgregar.length > 0) {
      console.log(`➕ Agregando ${equiposAAgregar.length} equipos al ticket #${ticketId}`);

      for (const equipoData of equiposAAgregar) {
        // Validar que el equipo exista y esté en estado OK
        const equipo = await prisma.equipo.findUnique({
          where: { id: equipoData.equipoId },
        });

        if (!equipo) {
          console.warn(`⚠️ Equipo #${equipoData.equipoId} no encontrado, omitiendo...`);
          continue;
        }

        if (equipo.estadoTecnico !== 'OK') {
          console.warn(`⚠️ Equipo #${equipoData.equipoId} no está en estado OK (estado: ${equipo.estadoTecnico}), omitiendo...`);
          continue;
        }

        // Crear el item en el ticket
        await prisma.ticketEquipoItem.create({
          data: {
            ticketId: ticketId,
            equipoId: equipoData.equipoId,
            tipoFallaId: equipoData.tipoFallaId || null,
            descripcionFalla: equipoData.descripcionFalla || '',
            estado: 'PENDIENTE',
          },
        });

        // Actualizar el equipo a FALLA_REPORTADA
        await prisma.equipo.update({
          where: { id: equipoData.equipoId },
          data: { estadoTecnico: 'FALLA_REPORTADA' },
        });

        // Crear entrada en el historial del equipo
        await prisma.historialEquipo.create({
          data: {
            equipoId: equipoData.equipoId,
            accion: 'CAMBIO_ESTADO_TECNICO',
            detalle: `Equipo agregado al ticket #${ticketId} por ${nombreUsuario}`,
            responsable: nombreUsuario,
            estadoTecnicoAnterior: 'OK',
            estadoTecnicoNuevo: 'FALLA_REPORTADA',
          },
        });

        console.log(`✅ Equipo #${equipoData.equipoId} agregado al ticket y marcado como FALLA_REPORTADA`);
      }
    }

    // Agregar comentario de edición
    let mensajeEdicion = `[Edición] Ticket actualizado por ${nombreUsuario}`;

    if (itemsARemover && itemsARemover.length > 0) {
      mensajeEdicion += ` - ${itemsARemover.length} equipo(s) removido(s)`;
    }

    if (equiposAAgregar && equiposAAgregar.length > 0) {
      mensajeEdicion += ` - ${equiposAAgregar.length} equipo(s) agregado(s)`;
    }

    await prisma.comentarioTicket.create({
      data: {
        ticketId,
        autorId: String(decoded.credencialDocenteId || decoded.id || 'desktop'),
        autorNombre: nombreUsuario,
        autorTipo: 'PROFESOR',
        mensaje: mensajeEdicion,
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
