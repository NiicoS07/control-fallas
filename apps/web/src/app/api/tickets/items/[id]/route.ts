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

// PATCH /api/tickets/items/[id] - Actualizar estado de un TicketEquipoItem individual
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

    const itemId = parseInt(params.id);
    const body = await req.json();
    const { action, qrCode, notasTecnico } = body;

    // action puede ser: "start_repair" o "mark_resolved"

    if (!action) {
      return NextResponse.json(
        { error: 'Acción requerida' },
        { status: 400, headers: corsHeaders }
      );
    }

    // Buscar el item con su equipo y ticket
    const item = await prisma.ticketEquipoItem.findUnique({
      where: { id: itemId },
      include: {
        equipo: true,
        ticket: true,
      },
    });

    if (!item) {
      return NextResponse.json(
        { error: 'Item no encontrado' },
        { status: 404, headers: corsHeaders }
      );
    }

    const nombreUsuario = typeof decoded.name === 'string' ? decoded.name :
                         typeof decoded.username === 'string' ? decoded.username :
                         'técnico';

    // Acción: Iniciar reparación (escanear QR)
    if (action === 'start_repair') {
      if (!qrCode) {
        return NextResponse.json(
          { error: 'Código QR requerido' },
          { status: 400, headers: corsHeaders }
        );
      }

      // Verificar que el QR corresponde al equipo del item
      if (item.equipo?.codigoQR !== qrCode) {
        return NextResponse.json(
          { error: 'El código QR no corresponde a este equipo' },
          { status: 400, headers: corsHeaders }
        );
      }

      // Verificar si ya está EN_REVISION para evitar duplicados
      if (item.estado === 'EN_REVISION') {
        console.log(`⚠️ Item ${itemId} ya está EN_REVISION, no se registra cambio`);
        return NextResponse.json(
          {
            success: true,
            message: 'El equipo ya está en reparación',
            item,
            alreadyInRepair: true,
          },
          { headers: corsHeaders }
        );
      }

      // Actualizar el item a EN_REVISION (el equipo físico irá a EN_REPARACION)
      const itemActualizado = await prisma.ticketEquipoItem.update({
        where: { id: itemId },
        data: { estado: 'EN_REVISION' },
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
      });

      // Actualizar el estado técnico del equipo físico a EN_REPARACION (solo si no lo está)
      const estadoEquipoActual = item.equipo?.estadoTecnico;
      if (estadoEquipoActual !== 'EN_REPARACION') {
        await prisma.equipo.update({
          where: { id: item.equipoId },
          data: { estadoTecnico: 'EN_REPARACION' },
        });

        // Crear entrada en el historial del equipo
        await prisma.historialEquipo.create({
          data: {
            equipoId: item.equipoId,
            accion: 'CAMBIO_ESTADO_TECNICO',
            detalle: `Reparación iniciada por ${nombreUsuario} - Ticket #${item.ticketId}, Item #${itemId}`,
            responsable: nombreUsuario,
            estadoTecnicoAnterior: estadoEquipoActual || 'FALLA_REPORTADA',
            estadoTecnicoNuevo: 'EN_REPARACION',
          },
        });
      }

      // Actualizar el ticket a EN_REVISION si está PENDIENTE
      if (item.ticket.estado === 'PENDIENTE') {
        await prisma.ticket.update({
          where: { id: item.ticketId },
          data: { estado: 'EN_REVISION' },
        });
      }

      // Emitir evento de actualización
      try {
        const { publishEvent } = await import('@/lib/realtime/publisher');
        await publishEvent('equipos-updated', {
          type: 'item-repair-started',
          ticketId: item.ticketId,
          itemId,
          equipoId: item.equipoId,
        });
        console.log('📢 Evento publicado: item-repair-started', itemId);
      } catch (e) {
        console.warn('No se pudo publicar evento:', e);
      }

      return NextResponse.json(
        {
          success: true,
          message: 'Reparación iniciada correctamente',
          item: itemActualizado,
        },
        { headers: corsHeaders }
      );
    }

    // Acción: Marcar como resuelto
    if (action === 'mark_resolved') {
      // Verificar si ya está REPARADO para evitar duplicados
      if (item.estado === 'REPARADO') {
        console.log(`⚠️ Item ${itemId} ya está REPARADO, no se registra cambio`);
        return NextResponse.json(
          {
            success: true,
            message: 'El equipo ya está reparado',
            item,
            alreadyResolved: true,
          },
          { headers: corsHeaders }
        );
      }

      // Actualizar el item a REPARADO con notas del técnico
      // Si es la primera vez que se repara (notasTecnicoOriginal es null), guardar también en original
      const updateData: any = {
        estado: 'REPARADO',
        notasTecnico: notasTecnico || null,
        fechaResolucion: new Date(),
      };

      // Si no existe notasTecnicoOriginal, guardar la nota actual como original
      if (!item.notasTecnicoOriginal && notasTecnico) {
        updateData.notasTecnicoOriginal = notasTecnico;
      }

      const itemActualizado = await prisma.ticketEquipoItem.update({
        where: { id: itemId },
        data: updateData,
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
      });

      // Actualizar el equipo físico a REPARADO (estado transitorio)
      const estadoEquipoActual = item.equipo?.estadoTecnico;
      if (estadoEquipoActual !== 'REPARADO') {
        await prisma.equipo.update({
          where: { id: item.equipoId },
          data: { estadoTecnico: 'REPARADO' },
        });

        // Crear entrada en el historial del equipo
        await prisma.historialEquipo.create({
          data: {
            equipoId: item.equipoId,
            accion: 'CAMBIO_ESTADO_TECNICO',
            detalle: `Equipo marcado como reparado por ${nombreUsuario} - Ticket #${item.ticketId}, Item #${itemId}`,
            responsable: nombreUsuario,
            estadoTecnicoAnterior: estadoEquipoActual || 'EN_REPARACION',
            estadoTecnicoNuevo: 'REPARADO',
          },
        });
      }

      // Verificar si todos los items del ticket están REPARADOS
      const todosLosItems = await prisma.ticketEquipoItem.findMany({
        where: { ticketId: item.ticketId },
      });

      const todosReparados = todosLosItems.every(
        (i) => i.estado === 'REPARADO'
      );

      // Si todos están reparados, actualizar el ticket a REPARADO
      if (todosReparados) {
        await prisma.ticket.update({
          where: { id: item.ticketId },
          data: { estado: 'REPARADO' },
        });
        console.log(`✅ Todos los items del ticket #${item.ticketId} están REPARADOS`);
      }

      // Actualizar la reapertura más reciente con las notas técnicas de ESTE ciclo
      // Esto permite que cada evento del timeline muestre sus propias notas
      if (notasTecnico) {
        const reaperturaMasReciente = await prisma.ticketReapertura.findFirst({
          where: { ticketId: item.ticketId },
          orderBy: { fechaReapertura: 'desc' },
        });

        if (reaperturaMasReciente) {
          // Obtener el mapa actual de notas técnicas o crear uno nuevo
          const notasMap = (reaperturaMasReciente.notasTecnicasAnteriores as Record<string, string>) || {};

          // Actualizar solo si este item fue reabierto en esta reapertura
          if (reaperturaMasReciente.equiposReabiertos.includes(itemId)) {
            notasMap[itemId.toString()] = notasTecnico;

            await prisma.ticketReapertura.update({
              where: { id: reaperturaMasReciente.id },
              data: { notasTecnicasAnteriores: notasMap },
            });

            console.log(`📝 Notas técnicas guardadas en reapertura #${reaperturaMasReciente.id} para item #${itemId}`);
          }
        }
      }

      // Emitir evento de actualización
      try {
        const { publishEvent } = await import('@/lib/realtime/publisher');
        await publishEvent('equipos-updated', {
          type: 'item-resolved',
          ticketId: item.ticketId,
          itemId,
          equipoId: item.equipoId,
          allItemsResolved: todosReparados,
        });
        console.log('📢 Evento publicado: item-resolved', itemId);
      } catch (e) {
        console.warn('No se pudo publicar evento:', e);
      }

      return NextResponse.json(
        {
          success: true,
          message: 'Item marcado como resuelto',
          item: itemActualizado,
          allItemsResolved: todosReparados,
        },
        { headers: corsHeaders }
      );
    }

    return NextResponse.json(
      { error: 'Acción no válida' },
      { status: 400, headers: corsHeaders }
    );
  } catch (error) {
    console.error('Error al actualizar item:', error);
    return NextResponse.json(
      { error: 'Error al actualizar item' },
      { status: 500, headers: corsHeaders }
    );
  }
}
