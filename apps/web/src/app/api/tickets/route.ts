import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { decode } from 'next-auth/jwt';
import { registrarAuditoria, obtenerInfoRequest } from '@/lib/audit';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

// OPTIONS handler for CORS preflight
export async function OPTIONS() {
  return NextResponse.json({}, { headers: corsHeaders });
}

// POST /api/tickets - Crear un nuevo ticket de falla
export async function POST(req: NextRequest) {
  try {
    console.log('📥 POST /api/tickets - Iniciando creación de ticket');

    // Verificar token JWT de Desktop
    const authHeader = req.headers.get('authorization');
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      console.log('❌ No hay token de autenticación');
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
      console.log('❌ Token inválido o expirado');
      return NextResponse.json(
        { error: 'Token inválido o expirado' },
        { status: 401, headers: corsHeaders }
      );
    }

    console.log('✅ Token válido, usuario:', decoded.name || decoded.username || decoded.id);

    // Obtener datos del cuerpo de la petición
    const credencialId = typeof decoded.credencialDocenteId === 'string' ? decoded.credencialDocenteId :
                        typeof decoded.id === 'string' ? decoded.id :
                        String(decoded.id || '');

    const body = await req.json();
    console.log('📦 Body recibido:', JSON.stringify(body, null, 2));

    const { equipos, titulo, descripcionGeneral } = body;

    // Validaciones
    if (!equipos || !Array.isArray(equipos) || equipos.length === 0) {
      console.log('❌ No hay equipos en el body');
      return NextResponse.json(
        { error: 'Debes seleccionar al menos un equipo' },
        { status: 400, headers: corsHeaders }
      );
    }

    console.log('🔍 Buscando información del primer equipo:', equipos[0].equipoId);

    // Obtener información del primer equipo para obtener laboratorio/aula
    const primerEquipo = await prisma.equipo.findUnique({
      where: { id: equipos[0].equipoId },
      include: {
        laboratorio: true,
        aula: true,
        credencialDocente: true,
      },
    });

    if (!primerEquipo) {
      console.log('❌ Equipo no encontrado:', equipos[0].equipoId);
      return NextResponse.json(
        { error: 'Equipo no encontrado' },
        { status: 404, headers: corsHeaders }
      );
    }

    console.log('✅ Primer equipo encontrado:', primerEquipo.id, 'Ubicación:', primerEquipo.laboratorio?.nombre || primerEquipo.aula?.nombre);

    const ubicacionNombre = primerEquipo.laboratorio?.nombre || primerEquipo.aula?.nombre || 'Sin ubicación';
    const tituloTicket = titulo || `Fallas en ${ubicacionNombre}`;

    const reportadoPorNombre = primerEquipo.credencialDocente?.descripcion ||
                              (typeof decoded.username === 'string' ? decoded.username :
                               typeof decoded.name === 'string' ? decoded.name :
                               'Sistema');

    console.log('📝 Creando ticket:', tituloTicket, 'Reportado por:', reportadoPorNombre);

    // Crear el ticket principal
    const ticket = await prisma.ticket.create({
      data: {
        titulo: tituloTicket,
        descripcion: descripcionGeneral || null,
        reportadoPor: credencialId || null,
        reportadoPorNombre,
        laboratorioId: primerEquipo.laboratorioId,
        aulaId: primerEquipo.aulaId,
        // Crear items de equipos
        itemsEquipo: {
          create: equipos.map((item: any) => {
            const descripcion = item.descripcion || 'Sin descripción';
            return {
              equipoId: item.equipoId,
              tipoFallaId: item.tipoFallaId || null,
              descripcionFalla: descripcion,
              descripcionFallaOriginal: descripcion, // Preservar descripción original
            };
          }),
        },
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
      },
    });

    // Actualizar el estado técnico de todos los equipos a FALLA_REPORTADA
    for (const item of equipos) {
      const equipoActual = await prisma.equipo.findUnique({
        where: { id: item.equipoId },
        select: { estadoTecnico: true },
      });

      await prisma.equipo.update({
        where: { id: item.equipoId },
        data: { estadoTecnico: 'FALLA_REPORTADA' },
      });

      // Crear entrada en el historial
      await prisma.historialEquipo.create({
        data: {
          equipoId: item.equipoId,
          accion: 'CAMBIO_ESTADO_TECNICO',
          detalle: `Falla reportada - Ticket #${ticket.id}: ${item.descripcion?.substring(0, 100) || 'Sin descripción'}`,
          responsable: reportadoPorNombre || 'Sistema',
          estadoTecnicoAnterior: equipoActual?.estadoTecnico || 'OK',
          estadoTecnicoNuevo: 'FALLA_REPORTADA',
        },
      });
    }

    // Emitir eventos de actualización para sincronización en tiempo real
    try {
      const { publishTicketEvent } = await import('@/lib/realtime/publisher');

      await publishTicketEvent({
        type: 'ticket-created',
        ticketId: ticket.id,
        titulo: tituloTicket,
        descripcion: descripcionGeneral || null,
        laboratorioId: primerEquipo.laboratorioId,
        aulaId: primerEquipo.aulaId,
        equipoIds: equipos.map((e: any) => e.equipoId)
      });
      console.log('📢 Eventos publicados: tickets-updated y equipos-updated (ticket-created)', ticket.id);
    } catch (e) {
      console.warn('No se pudo publicar evento de actualización:', e);
    }

    // Enviar notificación push a la app móvil (RF020)
    try {
      const { sendNotificationToTopic } = await import('@/lib/firebase-admin');
      await sendNotificationToTopic(
        'soporte-tickets', // Topic al que están suscritos los técnicos
        'Nuevo Ticket Reportado',
        `${tituloTicket} - ${equipos.length} equipo${equipos.length === 1 ? '' : 's'}`,
        {
          ticketId: ticket.id.toString(),
          type: 'new-ticket',
        }
      );
      console.log('📱 Notificación push enviada para ticket:', ticket.id);
    } catch (e) {
      console.warn('No se pudo enviar notificación push:', e);
      // No fallar si las notificaciones no están configuradas
    }

    // Registrar auditoría
    const { ipAddress, userAgent } = obtenerInfoRequest(req);
    await registrarAuditoria({
      accion: 'CREAR',
      entidad: 'Ticket',
      entidadId: ticket.id,
      usuarioId: credencialId || null,
      usuarioNombre: reportadoPorNombre,
      usuarioTipo: 'DOCENTE',
      descripcion: `Ticket "${tituloTicket}" creado con ${equipos.length} equipo${equipos.length !== 1 ? 's' : ''}`,
      metadata: {
        titulo: tituloTicket,
        laboratorioId: primerEquipo.laboratorioId,
        aulaId: primerEquipo.aulaId,
        cantidadEquipos: equipos.length,
      },
      ipAddress,
      userAgent,
    });

    console.log('✅ Ticket creado exitosamente:', ticket.id);
    return NextResponse.json(ticket, { status: 201, headers: corsHeaders });
  } catch (error) {
    console.error('❌ Error al crear ticket:', error);
    console.error('Error stack:', error instanceof Error ? error.stack : 'No stack');
    console.error('Error message:', error instanceof Error ? error.message : String(error));
    return NextResponse.json(
      { error: 'Error al crear el ticket', details: error instanceof Error ? error.message : String(error) },
      { status: 500, headers: corsHeaders }
    );
  }
}

// GET /api/tickets - Obtener tickets (con filtros opcionales)
export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const ticketId = searchParams.get('ticketId');
    const estado = searchParams.get('estado');
    const equipoId = searchParams.get('equipoId');
    const laboratorioId = searchParams.get('laboratorioId');
    const asignadoA = searchParams.get('asignadoA');
    const search = searchParams.get('search');
    const reportadoPor = searchParams.get('reportadoPor');

    const where: any = {};

    if (ticketId) {
      where.id = parseInt(ticketId);
    }

    if (estado) {
      where.estado = estado;
    }

    if (laboratorioId) {
      where.laboratorioId = parseInt(laboratorioId);
    }

    if (reportadoPor) {
      where.reportadoPor = reportadoPor;
    }

    if (asignadoA) {
      where.asignadoA = asignadoA;
    }

    if (equipoId) {
      where.itemsEquipo = {
        some: { equipoId: parseInt(equipoId) },
      };
    }

    if (search) {
      where.OR = [
        { titulo: { contains: search, mode: 'insensitive' } },
        { descripcion: { contains: search, mode: 'insensitive' } },
        { reportadoPorNombre: { contains: search, mode: 'insensitive' } },
        { asignadoANombre: { contains: search, mode: 'insensitive' } },
      ];
    }

    // Optimización: Si se pide un ticket específico, usar findUnique con menos includes
    if (ticketId && Object.keys(where).length === 1) {
      const ticket = await prisma.ticket.findUnique({
        where: { id: parseInt(ticketId) },
        include: {
          itemsEquipo: {
            include: {
              equipo: {
                select: {
                  id: true,
                  codigoQR: true,
                  estadoTecnico: true,
                  tipo: { select: { id: true, nombre: true, icono: true } },
                  marca: { select: { id: true, nombre: true } },
                  modelo: { select: { id: true, nombre: true } },
                },
              },
              tipoFalla: { select: { id: true, nombre: true } },
            },
          },
          comentarios: {
            orderBy: { createdAt: 'asc' },
            select: {
              id: true,
              autorNombre: true,
              autorTipo: true,
              mensaje: true,
              createdAt: true,
              status: true,
            },
          },
        },
      });

      if (!ticket) {
        return NextResponse.json({ error: 'Ticket no encontrado' }, { status: 404, headers: corsHeaders });
      }

      // Solo obtener laboratorio/aula si existe
      let laboratorio = null;
      let aula = null;

      if (ticket.laboratorioId) {
        laboratorio = await prisma.laboratorio.findUnique({
          where: { id: ticket.laboratorioId },
          select: { id: true, nombre: true, numero: true },
        });
      }

      if (ticket.aulaId) {
        aula = await prisma.aula.findUnique({
          where: { id: ticket.aulaId },
          select: { id: true, nombre: true, numero: true },
        });
      }

      // Devolver como array para mantener compatibilidad con código existente
      return NextResponse.json([{ ...ticket, laboratorio, aula }], { headers: corsHeaders });
    }

    // Para múltiples tickets, usar query más ligero
    const tickets = await prisma.ticket.findMany({
      where,
      include: {
        itemsEquipo: {
          include: {
            equipo: {
              select: {
                id: true,
                codigoQR: true,
                estadoTecnico: true,
                tipo: { select: { id: true, nombre: true, icono: true } },
                marca: { select: { id: true, nombre: true } },
                modelo: { select: { id: true, nombre: true } },
              },
            },
            tipoFalla: { select: { id: true, nombre: true } },
          },
        },
        comentarios: {
          orderBy: { createdAt: 'asc' },
          select: {
            id: true,
            autorNombre: true,
            autorTipo: true,
            mensaje: true,
            createdAt: true,
            status: true,
          },
        },
      },
      orderBy: { fechaReporte: 'desc' },
      take: 100, // Limitar a 100 tickets para evitar sobrecarga
    });

    // Obtener laboratorios y aulas en una sola query si hay muchos tickets
    const labIds = [...new Set(tickets.map(t => t.laboratorioId).filter((id): id is number => id !== null))];
    const aulaIds = [...new Set(tickets.map(t => t.aulaId).filter((id): id is number => id !== null))];

    const [laboratorios, aulas] = await Promise.all([
      labIds.length > 0 ? prisma.laboratorio.findMany({
        where: { id: { in: labIds } },
        select: { id: true, nombre: true, numero: true },
      }) : Promise.resolve([]),
      aulaIds.length > 0 ? prisma.aula.findMany({
        where: { id: { in: aulaIds } },
        select: { id: true, nombre: true, numero: true },
      }) : Promise.resolve([]),
    ]);

    // Mapear laboratorios y aulas a objetos para acceso rápido
    const labMap = new Map(laboratorios.map(l => [l.id, l]));
    const aulaMap = new Map(aulas.map(a => [a.id, a]));

    // Enriquecer tickets con datos de laboratorio/aula
    const enrichedTickets = tickets.map(ticket => ({
      ...ticket,
      laboratorio: ticket.laboratorioId ? labMap.get(ticket.laboratorioId) : null,
      aula: ticket.aulaId ? aulaMap.get(ticket.aulaId) : null,
    }));

    return NextResponse.json(enrichedTickets, { headers: corsHeaders });
  } catch (error) {
    console.error('Error al obtener tickets:', error);
    return NextResponse.json(
      { error: 'Error al obtener tickets' },
      { status: 500, headers: corsHeaders }
    );
  }
}
