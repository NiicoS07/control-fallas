import { esTicketAbierto } from "@/lib/tickets/estados";
import { desktopSpaceSelect } from '@/lib/api/desktop-space-metadata';
import { NextRequest } from 'next/server';
import { ApiError, jsonError, jsonSuccess, toApiError } from '@/lib/api/rest';
import { numericId } from '@/lib/api/ticket-command';
import { authorize } from '@/lib/auth/authorize';
import { authenticateRequest } from '@/lib/auth/session';
import { prisma } from '@/lib/prisma';
import { resolverNombresUsuarios } from '@/lib/usuarios/nombres';

export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const principal = await authenticateRequest(req);
    const id = numericId(params.id, 'Ticket ID');
    const ticket = await prisma.ticket.findUnique({ where: { id }, include: {
      asignaciones: { orderBy: { fecha: 'asc' } },
      solicitudOrigen: { select: { id: true, titulo: true } },
      mantencionesDerivadas: { select: { id: true, estado: true, periodo: true } },
      itemsEquipo: { include: { equipo: { include: { tipo: true, marca: true, modelo: true, laboratorio: principal.kind === 'DESKTOP_CREDENTIAL' ? { select: desktopSpaceSelect } : true, aula: principal.kind === 'DESKTOP_CREDENTIAL' ? { select: desktopSpaceSelect } : true } }, tipoFalla: true,
        // Solo en una solicitud: las fallas que soporte abrio desde este equipo
        // cuando quedo CON_FALLA. El cliente las necesita para enlazarlas y
        // para no ofrecer abrir una segunda mientras haya una abierta.
        fallasDerivadas: { select: { id: true, version: true, titulo: true, estado: true, fechaReporte: true }, orderBy: { id: 'desc' } } } },
      // Y al reves: una falla que nacio de una solicitud dice de cual.
      solicitudItemOrigen: { select: { id: true, ticketId: true, equipoId: true } },
      categoriaMantencion: { select: { id: true, nombre: true } },
      comentarios: { orderBy: { createdAt: 'desc' } }, reaperturas: { orderBy: { fechaReapertura: 'asc' } },
    } });
    if (!ticket) throw new ApiError(404, 'NOT_FOUND', 'Ticket no encontrado');
    // TICKET_VIEW es mas amplia que TICKET_COMMENT: tambien deja ver (no
    // comentar) un PENDIENTE sin asignar, que es lo que un soporte puede
    // tomar desde el tablero (RF041 / tablero-autorizacion).
    authorize(principal, 'TICKET_VIEW', ticket);
    // Los clientes no replican la regla: el servidor dice si quien mira puede
    // escribir (soporte asignado o quien reporto, y solo con el ticket abierto).
    let puedeComentar = !ticket.mantencionesDerivadas.length && esTicketAbierto(ticket.estado);
    if (puedeComentar) {
      try { authorize(principal, 'TICKET_COMMENT', ticket); } catch { puedeComentar = false; }
    }
    const nombres = await resolverNombresUsuarios(ticket.tenantId, [ticket.asignadoA, ticket.reportadoPor, ...ticket.comentarios.map((c) => c.autorId), ...ticket.asignaciones.map((a) => a.usuarioId)]);
    return jsonSuccess({
      ...ticket,
      asignadoANombre:
        (ticket.asignadoA && nombres.get(ticket.asignadoA)) || ticket.asignadoANombre,
      reportadoPorNombre:
        (ticket.reportadoPor && nombres.get(ticket.reportadoPor)) || ticket.reportadoPorNombre,
      asignaciones: ticket.asignaciones.map((asignacion) => ({
        ...asignacion,
        nombre: nombres.get(asignacion.usuarioId) || asignacion.nombre,
      })),
      comentarios: ticket.comentarios.map((comentario) => ({
        ...comentario,
        autorNombre:
          (comentario.autorId && nombres.get(comentario.autorId)) || comentario.autorNombre,
      })),
      puedeComentar,
    });
  } catch (error) { return jsonError(toApiError(error)); }
}

export async function PUT(req: NextRequest) {
  try {
    await authenticateRequest(req);
    throw new ApiError(410, 'ENDPOINT_RETIRED', 'Usa los comandos especificos de ticket');
  } catch (error) { return jsonError(toApiError(error)); }
}
