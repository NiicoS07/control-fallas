import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { decode } from 'next-auth/jwt';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

// OPTIONS handler for CORS preflight
export async function OPTIONS() {
  return NextResponse.json({}, { headers: corsHeaders });
}

// POST /api/tickets/[id]/start-repair - Iniciar reparación escaneando QR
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
    const body = await req.json();
    const { qrCode } = body;

    if (!qrCode) {
      return NextResponse.json(
        { error: 'Código QR requerido' },
        { status: 400, headers: corsHeaders }
      );
    }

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

    // Verificar que el QR corresponde a uno de los equipos del ticket
    const equipoItem = ticket.itemsEquipo.find(
      (item) => item.equipo?.codigoQR === qrCode
    );

    if (!equipoItem) {
      return NextResponse.json(
        { error: 'El equipo escaneado no pertenece a este ticket' },
        { status: 400, headers: corsHeaders }
      );
    }

    const estadoTecnicoActual = equipoItem.equipo?.estadoTecnico;

    // Verificar si el equipo ya está EN_REPARACION para evitar duplicados en historial
    if (estadoTecnicoActual === 'EN_REPARACION') {
      console.log(`⚠️ Equipo ${equipoItem.equipoId} ya está EN_REPARACION, no se registra cambio`);
      return NextResponse.json(
        {
          success: true,
          message: 'El equipo ya está en reparación',
          equipoId: equipoItem.equipoId,
          alreadyInRepair: true,
        },
        { headers: corsHeaders }
      );
    }

    // Actualizar el estado del item a EN_REVISION (en proceso de reparación)
    await prisma.ticketEquipoItem.update({
      where: { id: equipoItem.id },
      data: { estado: 'EN_REVISION' },
    });

    // Actualizar el estado técnico del equipo a EN_REPARACION
    await prisma.equipo.update({
      where: { id: equipoItem.equipoId },
      data: { estadoTecnico: 'EN_REPARACION' },
    });

    // Crear entrada en el historial del equipo
    const nombreUsuario = typeof decoded.name === 'string' ? decoded.name :
                         typeof decoded.username === 'string' ? decoded.username :
                         'técnico';

    await prisma.historialEquipo.create({
      data: {
        equipoId: equipoItem.equipoId,
        accion: 'CAMBIO_ESTADO_TECNICO',
        detalle: `Reparación iniciada por ${nombreUsuario} - Ticket #${ticketId}`,
        responsable: nombreUsuario,
        estadoTecnicoAnterior: estadoTecnicoActual || 'FALLA_REPORTADA',
        estadoTecnicoNuevo: 'EN_REPARACION',
      },
    });

    // Emitir eventos de actualización para sincronización en tiempo real
    try {
      const { publishTicketEvent } = await import('@/lib/realtime/publisher');

      // Evento para actualizar tickets en todas las apps
      await publishTicketEvent({
        type: 'ticket-repair-started',
        ticketId: ticket.id,
        equipoId: equipoItem.equipoId,
      });

      console.log('📢 Eventos publicados: ticket-repair-started para ticket', ticket.id);
    } catch (e) {
      console.warn('No se pudo publicar evento de actualización:', e);
    }

    return NextResponse.json(
      {
        success: true,
        message: 'Reparación iniciada correctamente',
        equipoId: equipoItem.equipoId,
      },
      { headers: corsHeaders }
    );
  } catch (error) {
    console.error('Error al iniciar reparación:', error);
    return NextResponse.json(
      { error: 'Error al iniciar reparación' },
      { status: 500, headers: corsHeaders }
    );
  }
}
