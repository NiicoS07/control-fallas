import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, PUT, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

export async function OPTIONS() {
  return NextResponse.json({}, { headers: corsHeaders });
}

// GET /api/tickets/[id] - Obtener un ticket específico
export async function GET(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const ticketId = parseInt(params.id);

    if (isNaN(ticketId)) {
      return NextResponse.json(
        { error: 'ID de ticket inválido' },
        { status: 400, headers: corsHeaders }
      );
    }

    const ticket = await prisma.ticket.findUnique({
      where: { id: ticketId },
      include: {
        itemsEquipo: {
          include: {
            equipo: {
              include: {
                tipo: true,
                marca: true,
                modelo: true,
                laboratorio: true,
                aula: true,
              },
            },
            tipoFalla: true,
          },
        },
        comentarios: {
          orderBy: { createdAt: 'desc' },
        },
        reaperturas: {
          orderBy: { fechaReapertura: 'asc' },
        },
      },
    });

    if (!ticket) {
      return NextResponse.json(
        { error: 'Ticket no encontrado' },
        { status: 404, headers: corsHeaders }
      );
    }

    // Obtener la ubicación ORIGINAL del ticket (donde fue reportado)
    let ubicacionOriginal = 'Sin ubicación';
    if (ticket.laboratorioId) {
      const lab = await prisma.laboratorio.findUnique({
        where: { id: ticket.laboratorioId },
        select: { nombre: true, numero: true },
      });
      if (lab) {
        // Devolver nombre completo: "Laboratorio 505" o solo nombre si no hay número
        ubicacionOriginal = lab.numero
          ? `${lab.nombre} ${lab.numero}`
          : lab.nombre;
      }
    } else if (ticket.aulaId) {
      const aula = await prisma.aula.findUnique({
        where: { id: ticket.aulaId },
        select: { nombre: true, numero: true },
      });
      if (aula) {
        // Devolver nombre completo: "Aula 301" o solo nombre si no hay número
        ubicacionOriginal = aula.numero
          ? `${aula.nombre} ${aula.numero}`
          : aula.nombre;
      }
    }

    // Formatear datos para el frontend
    const tipoEquipo = ticket.itemsEquipo[0]?.equipo?.tipo?.nombre || 'Sin tipo';
    const tipoFalla = ticket.itemsEquipo[0]?.tipoFalla?.nombre || 'Sin categoría';

    const formattedTicket = {
      id: ticket.id,
      titulo: ticket.titulo,
      descripcion: ticket.descripcion,
      estado: ticket.estado,
      ubicacion: ubicacionOriginal, // Ubicación original del ticket
      laboratorioId: ticket.laboratorioId,
      aulaId: ticket.aulaId,
      tipoEquipo: tipoEquipo,
      tipoFalla: tipoFalla,
      cantidadEquipos: ticket.itemsEquipo.length,
      createdAt: ticket.fechaReporte,
      updatedAt: ticket.updatedAt,
      fechaCierre: ticket.fechaCierre,
      reportadoPor: ticket.reportadoPorNombre || 'Desconocido',
      asignadoA: ticket.asignadoA,
      asignadoANombre: ticket.asignadoANombre,
      itemsEquipo: ticket.itemsEquipo,
      comentarios: ticket.comentarios,
      reaperturas: ticket.reaperturas,
    };

    return NextResponse.json(formattedTicket, { headers: corsHeaders });
  } catch (error) {
    console.error('Error al obtener ticket:', error);
    return NextResponse.json(
      { error: 'Error al obtener el ticket' },
      { status: 500, headers: corsHeaders }
    );
  }
}

// PUT /api/tickets/[id] - Actualizar un ticket
export async function PUT(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const ticketId = parseInt(params.id);

    if (isNaN(ticketId)) {
      return NextResponse.json(
        { error: 'ID de ticket inválido' },
        { status: 400, headers: corsHeaders }
      );
    }

    const body = await req.json();
    const { estado, asignadoA, asignadoANombre, observaciones } = body;

    const updateData: any = {};

    if (estado) updateData.estado = estado;
    if (asignadoA !== undefined) updateData.asignadoA = asignadoA;
    if (asignadoANombre !== undefined) updateData.asignadoANombre = asignadoANombre;

    const ticket = await prisma.ticket.update({
      where: { id: ticketId },
      data: updateData,
      include: {
        itemsEquipo: {
          include: {
            equipo: true,
            tipoFalla: true,
          },
        },
      },
    });

    // Si hay observaciones, crear un comentario
    if (observaciones) {
      await prisma.comentarioTicket.create({
        data: {
          ticketId: ticketId,
          autorId: asignadoA || 'sistema',
          autorNombre: asignadoANombre || 'Sistema',
          autorTipo: 'SOPORTE_TECNICO',
          mensaje: observaciones,
        },
      });
    }

    // Emitir evento de actualización
    try {
      const { publishEvent } = await import('@/lib/realtime/publisher');
      await publishEvent('equipos-updated', {
        type: 'ticket-updated',
        ticketId: ticket.id,
      });
    } catch (e) {
      console.warn('No se pudo publicar evento de actualización:', e);
    }

    return NextResponse.json(ticket, { headers: corsHeaders });
  } catch (error) {
    console.error('Error al actualizar ticket:', error);
    return NextResponse.json(
      { error: 'Error al actualizar el ticket' },
      { status: 500, headers: corsHeaders }
    );
  }
}
