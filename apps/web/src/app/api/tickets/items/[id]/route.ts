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

    // VALIDACIÓN CRÍTICA: Verificar que el técnico actual sea el asignado al ticket
    const userId = String(decoded.id);
    const asignadoA = item.ticket.asignadoA ? String(item.ticket.asignadoA) : null;

    if (!asignadoA) {
      return NextResponse.json(
        {
          error: 'Este ticket no está asignado a ningún técnico. Debes tomar el ticket primero.',
          ticketId: item.ticketId
        },
        { status: 403, headers: corsHeaders }
      );
    }

    if (asignadoA !== userId) {
      console.log(`❌ Permiso denegado: userId=${userId}, asignadoA=${asignadoA}`);
      return NextResponse.json(
        {
          error: 'Solo el técnico asignado a este ticket puede reparar sus equipos',
          asignadoA: item.ticket.asignadoANombre,
          ticketId: item.ticketId
        },
        { status: 403, headers: corsHeaders }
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

      // VALIDACIÓN DE CONSISTENCIA: Actualizar estado del ticket según items
      // Si está PENDIENTE y se inicia reparación → EN_REVISION
      if (item.ticket.estado === 'PENDIENTE') {
        await prisma.ticket.update({
          where: { id: item.ticketId },
          data: { estado: 'EN_REVISION' },
        });
        console.log(`🔄 Ticket #${item.ticketId}: PENDIENTE → EN_REVISION (consistencia de estados)`);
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

      // 🚀 OPTIMIZACIÓN: Preparar datos y ejecutar en PARALELO
      const updateData: any = {
        estado: 'REPARADO',
        notasTecnico: notasTecnico || null,
        fechaResolucion: new Date(),
      };

      // Si no existe notasTecnicoOriginal, guardar la nota actual como original
      if (!item.notasTecnicoOriginal && notasTecnico) {
        updateData.notasTecnicoOriginal = notasTecnico;
      }

      const estadoEquipoActual = item.equipo?.estadoTecnico;

      // Preparar operaciones paralelas
      const operaciones: Promise<any>[] = [
        // 1. Actualizar item (SELECT optimizado - solo campos necesarios)
        prisma.ticketEquipoItem.update({
          where: { id: itemId },
          data: updateData,
          select: {
            id: true,
            ticketId: true,
            equipoId: true,
            estado: true,
            notasTecnico: true,
            fechaResolucion: true,
            equipo: {
              select: {
                id: true,
                codigoQR: true,
                tipo: { select: { id: true, nombre: true } },
                marca: { select: { id: true, nombre: true } },
                modelo: { select: { id: true, nombre: true } },
              }
            },
            tipoFalla: { select: { id: true, nombre: true } }
          },
        }),
      ];

      // 2 y 3. Actualizar equipo + historial (solo si es necesario)
      if (estadoEquipoActual !== 'REPARADO') {
        operaciones.push(
          prisma.equipo.update({
            where: { id: item.equipoId },
            data: { estadoTecnico: 'REPARADO' },
            select: { id: true, estadoTecnico: true },
          })
        );

        operaciones.push(
          prisma.historialEquipo.create({
            data: {
              equipoId: item.equipoId,
              accion: 'CAMBIO_ESTADO_TECNICO',
              detalle: `Equipo marcado como reparado por ${nombreUsuario} - Ticket #${item.ticketId}, Item #${itemId}`,
              responsable: nombreUsuario,
              estadoTecnicoAnterior: estadoEquipoActual || 'EN_REPARACION',
              estadoTecnicoNuevo: 'REPARADO',
            },
            select: { id: true },
          })
        );
      }

      // Ejecutar TODO en paralelo
      const [itemActualizado] = await Promise.all(operaciones);

      // 🚀 RESPONDER INMEDIATAMENTE (no esperar validaciones ni eventos)
      const response = NextResponse.json(
        {
          success: true,
          message: 'Item marcado como resuelto',
          item: itemActualizado,
        },
        { headers: corsHeaders }
      );

      // 🚀 FIRE-AND-FORGET: Validaciones + Eventos en background
      (async () => {
        try {
          // Verificar consistencia de estados del ticket
          const todosLosItems = await prisma.ticketEquipoItem.findMany({
            where: { ticketId: item.ticketId },
            select: { id: true, estado: true }
          });

          const todosReparados = todosLosItems.every(i => i.estado === 'REPARADO');
          const algunoEnRevision = todosLosItems.some(i => i.estado === 'EN_REVISION');

          // Actualizar estado del ticket si es necesario
          if (todosReparados) {
            await prisma.ticket.update({
              where: { id: item.ticketId },
              data: { estado: 'REPARADO' },
            });
            console.log(`✅ Ticket #${item.ticketId}: → REPARADO (todos reparados)`);
          } else if (algunoEnRevision && item.ticket.estado === 'PENDIENTE') {
            await prisma.ticket.update({
              where: { id: item.ticketId },
              data: { estado: 'EN_REVISION' },
            });
            console.log(`🔄 Ticket #${item.ticketId}: PENDIENTE → EN_REVISION`);
          }

          // Actualizar reapertura con notas (si existe)
          if (notasTecnico) {
            const reapertura = await prisma.ticketReapertura.findFirst({
              where: { ticketId: item.ticketId },
              orderBy: { fechaReapertura: 'desc' },
            });

            if (reapertura && reapertura.equiposReabiertos.includes(itemId)) {
              const notasMap = (reapertura.notasTecnicasAnteriores as Record<string, string>) || {};
              notasMap[itemId.toString()] = notasTecnico;

              await prisma.ticketReapertura.update({
                where: { id: reapertura.id },
                data: { notasTecnicasAnteriores: notasMap },
              });
              console.log(`📝 Notas guardadas en reapertura #${reapertura.id} para item #${itemId}`);
            }
          }

          // Publicar eventos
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
          console.error('❌ Error en operaciones background (item-resolved):', e);
        }
      })();

      return response;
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
