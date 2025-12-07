import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { decode } from 'next-auth/jwt';
import { registrarAuditoria, obtenerInfoRequest } from '@/lib/audit';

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

    // Obtener motivo, equipos seleccionados y datos de equipos del body
    const body = await req.json().catch(() => ({}));
    const motivo = typeof body?.motivo === 'string' ? body.motivo.trim() : 'El problema persiste';
    const equiposSeleccionados = Array.isArray(body?.equiposSeleccionados) ? body.equiposSeleccionados : [];
    const equiposData = Array.isArray(body?.equiposData) ? body.equiposData : [];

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

    // Validar que se hayan seleccionado equipos
    if (equiposSeleccionados.length === 0) {
      return NextResponse.json(
        { error: 'Debe seleccionar al menos un equipo para reabrir' },
        { status: 400, headers: corsHeaders }
      );
    }

    // Validar que los IDs seleccionados pertenezcan a este ticket
    const itemsDelTicket = ticket.itemsEquipo.map(item => item.id);
    const itemsValidos = equiposSeleccionados.filter((id: number) => itemsDelTicket.includes(id));

    if (itemsValidos.length === 0) {
      return NextResponse.json(
        { error: 'Los equipos seleccionados no pertenecen a este ticket' },
        { status: 400, headers: corsHeaders }
      );
    }

    const nombreUsuario = typeof decoded.name === 'string' ? decoded.name :
                         typeof decoded.username === 'string' ? decoded.username :
                         'Usuario';

    const autorId = String(decoded.credencialDocenteId || decoded.id || 'desktop');
    const autorTipo = decoded.credencialDocenteId ? 'DOCENTE' : 'SOPORTE_TECNICO';

    // Preparar el mapa de descripciones de fallas para el historial
    const descripcionesFallasMap: Record<string, string> = {};
    const notasTecnicasAnterioresMap: Record<string, string> = {};

    if (equiposData.length > 0) {
      for (const equipoData of equiposData) {
        const itemId = equipoData.itemId;
        const nuevaDescripcion = equipoData.nuevaDescripcion;
        if (itemId && nuevaDescripcion && nuevaDescripcion.trim() !== '' && itemsValidos.includes(itemId)) {
          descripcionesFallasMap[itemId.toString()] = nuevaDescripcion.trim();
        }
      }
    }

    // NO guardar notas técnicas aquí, se guardarán DESPUÉS cuando el técnico repare
    // Las notas se actualizarán en el endpoint /api/tickets/items/[id] cuando se marca como resuelto
    // Esto permite que cada reapertura muestre las notas del ciclo de reparación correspondiente

    // Crear registro de reapertura en el historial con las descripciones y notas técnicas anteriores
    const reapertura = await prisma.ticketReapertura.create({
      data: {
        ticketId,
        reabiertoPor: autorId,
        reabiertoPorNombre: nombreUsuario,
        reabiertoPorTipo: autorTipo,
        motivo,
        equiposReabiertos: itemsValidos,
        descripcionesFallas: Object.keys(descripcionesFallasMap).length > 0 ? descripcionesFallasMap : undefined,
        // notasTecnicasAnteriores se llenará después cuando el técnico marque como reparado
      },
    });

    // Agregar comentario de reapertura
    await prisma.comentarioTicket.create({
      data: {
        ticketId,
        autorId,
        autorNombre: nombreUsuario,
        autorTipo,
        mensaje: `[Reapertura] ${motivo} (${itemsValidos.length} equipo${itemsValidos.length !== 1 ? 's' : ''} reabierto${itemsValidos.length !== 1 ? 's' : ''})`,
      },
    });

    // MEJORA: Reabrir el ticket manteniendo la asignación del técnico anterior
    // Esto permite que el mismo técnico pueda continuar con el ticket si lo desea
    // Si no quiere, puede liberarlo
    const ticketReabierto = await prisma.ticket.update({
      where: { id: ticketId },
      data: {
        estado: 'PENDIENTE',
        fechaCierre: null, // Quitar fecha de cierre
        // NO tocamos asignadoA ni asignadoANombre - se mantiene la asignación
      },
    });

    console.log(`ℹ️ Ticket reabierto manteniendo asignación a: ${ticket.asignadoANombre || 'sin asignar'}`);

    // Resetear el estado de los items seleccionados a PENDIENTE y limpiar notas técnicas
    await prisma.ticketEquipoItem.updateMany({
      where: {
        id: { in: itemsValidos },
      },
      data: {
        estado: 'PENDIENTE',
        fechaResolucion: null,
        notasTecnico: null, // Limpiar notas técnicas para la nueva reparación
      },
    });

    // Actualizar descripciones de falla si se proporcionaron nuevas descripciones
    if (equiposData.length > 0) {
      for (const equipoData of equiposData) {
        const itemId = equipoData.itemId;
        const nuevaDescripcion = equipoData.nuevaDescripcion;

        // Solo actualizar si se proporcionó una nueva descripción y no está vacía
        if (itemId && nuevaDescripcion && nuevaDescripcion.trim() !== '' && itemsValidos.includes(itemId)) {
          // Simplemente reemplazar la descripción con la nueva (sin concatenar)
          await prisma.ticketEquipoItem.update({
            where: { id: itemId },
            data: {
              descripcionFalla: nuevaDescripcion.trim(),
            },
          });
          console.log(`✏️ Descripción de falla reemplazada para item #${itemId}`);
        }
      }
    }

    // Obtener los equipos seleccionados
    const itemsSeleccionados = ticket.itemsEquipo.filter(item => itemsValidos.includes(item.id));
    const equiposIds = itemsSeleccionados.map(item => item.equipoId);

    // Marcar equipos como FALLA_REPORTADA nuevamente
    if (equiposIds.length > 0) {
      // Actualizar equipos a FALLA_REPORTADA
      await prisma.equipo.updateMany({
        where: {
          id: { in: equiposIds },
        },
        data: {
          estadoTecnico: 'FALLA_REPORTADA',
        },
      });

      // Crear entradas en el historial para los equipos que cambiaron de estado
      for (const item of itemsSeleccionados) {
        await prisma.historialEquipo.create({
          data: {
            equipoId: item.equipoId,
            accion: 'CAMBIO_ESTADO_TECNICO',
            detalle: `Ticket #${ticketId} reabierto por ${nombreUsuario} - ${motivo}`,
            responsable: nombreUsuario,
            estadoTecnicoAnterior: item.equipo?.estadoTecnico || 'OK',
            estadoTecnicoNuevo: 'FALLA_REPORTADA',
          },
        });
      }

      console.log(`✅ ${equiposIds.length} equipos marcados como FALLA_REPORTADA al reabrir ticket #${ticketId}`);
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

    // Enviar notificación push a la app móvil (RF029)
    try {
      const { sendNotificationToTopic } = await import('@/lib/firebase-admin');
      await sendNotificationToTopic(
        'soporte-tickets', // Topic al que están suscritos los técnicos
        'Ticket Reabierto',
        `${nombreUsuario} reabrió el ticket: ${ticket.titulo}`,
        {
          ticketId: ticketId.toString(),
          type: 'ticket-reopened',
        }
      );
      console.log('📱 Notificación push enviada para ticket reabierto:', ticketId);
    } catch (e) {
      console.warn('No se pudo enviar notificación push:', e);
      // No fallar si las notificaciones no están configuradas
    }

    // Registrar auditoría
    const { ipAddress, userAgent } = obtenerInfoRequest(req);
    await registrarAuditoria({
      accion: 'ACTUALIZAR',
      entidad: 'Ticket',
      entidadId: ticketId,
      usuarioId: autorId,
      usuarioNombre: nombreUsuario,
      usuarioTipo: autorTipo,
      descripcion: `Ticket #${ticketId} reabierto - ${itemsValidos.length} equipo${itemsValidos.length !== 1 ? 's' : ''} seleccionado${itemsValidos.length !== 1 ? 's' : ''}`,
      metadata: {
        motivo,
        equiposReabiertos: itemsValidos,
        reaperturaId: reapertura.id,
      },
      ipAddress,
      userAgent,
    });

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
