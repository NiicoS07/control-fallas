import { esTicketCerrado } from "@/lib/tickets/estados";
import { NextRequest } from 'next/server';
import { withIdempotency, PrincipalKind } from '@/lib/api/idempotency';
import { ApiError, jsonError, jsonSuccess, successOutcome, toApiError } from '@/lib/api/rest';
import { loadTicketForCommand, numericId, principalAuthorType, displayNameFor } from '@/lib/api/ticket-command';
import { AggregateType, DomainEventType, actorFromPrincipal, emitDomainEvents, queryKeys, supportFcmTargetsForUser, ticketScopes } from '@/lib/api/realtime-events';
import { authorize, requireTenant } from '@/lib/auth/authorize';
import { authenticateRequest, principalKind } from '@/lib/auth/session';
import { prisma } from '@/lib/prisma';
import { resolverNombresUsuarios } from '@/lib/usuarios/nombres';

/**
 * Refetch liviano para RF024: cuando el único cambio de un evento es
 * `commented`, alcanza con volver a pedir los comentarios en vez del
 * detalle completo (ver `tipoRefetchParaEvento`). Misma autorizacion y mismo
 * tenant que `GET /api/tickets/[id]` -- `TICKET_VIEW`, el mismo predicado que
 * ya protege el detalle -- para que un soporte que puede ver un PENDIENTE sin
 * asignar (RF041 / tablero-autorizacion) no reciba 403 al refrescar los
 * comentarios de ese mismo ticket. El POST sigue con `TICKET_COMMENT`, mas
 * estricta: ver el ticket antes de tomarlo no habilita a comentarlo.
 */
export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const principal = await authenticateRequest(req);
    const ticketId = numericId(params.id, 'Ticket ID');
    const ticket = await prisma.ticket.findUnique({
      where: { id: ticketId },
      select: { tenantId: true, reportadoPor: true, asignadoA: true, estado: true, mantencionProgramada: true, asignaciones: { select: { usuarioId: true } } },
    });
    if (!ticket) throw new ApiError(404, 'NOT_FOUND', 'Ticket no encontrado');
    authorize(principal, 'TICKET_VIEW', ticket);
    const comentarios = await prisma.comentarioTicket.findMany({
      where: { tenantId: ticket.tenantId, ticketId },
      orderBy: { createdAt: 'desc' },
    });
    const nombres = await resolverNombresUsuarios(ticket.tenantId, comentarios.map((c) => c.autorId));
    return jsonSuccess(comentarios.map((comentario) => ({
      ...comentario,
      autorNombre:
        (comentario.autorId && nombres.get(comentario.autorId)) || comentario.autorNombre,
    })));
  } catch (error) { return jsonError(toApiError(error)); }
}

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const principal = await authenticateRequest(req);
    const ticketId = numericId(params.id, 'Ticket ID');
    const body = await req.json().catch(() => ({}));
    const mensaje = typeof body?.mensaje === 'string' ? body.mensaje.trim() : typeof body?.content === 'string' ? body.content.trim() : '';
    return withIdempotency({ request: req, routeId: 'ticket.comment', principalKind: principalKind(principal),
      principalId: principal.id, body, execute: async (tx, context) => {
        if (!mensaje) throw new ApiError(400, 'BAD_REQUEST', 'El comentario no puede estar vacio');
        const tenantId = requireTenant(principal);
        const ticket = await loadTicketForCommand(tx, principal, ticketId, 'TICKET_COMMENT');
        // Un ticket cerrado o cancelado ya no admite conversacion (igual en web,
        // escritorio y movil). Se valida dentro de la transaccion, antes del CAS
        // sobre Ticket.version, asi un cierre concurrente no deja pasar el
        // comentario. Los avisos de sistema de close/cancelar/reabrir no pasan
        // por esta ruta: los escriben esas rutas directamente.
        if (esTicketCerrado(ticket.estado)) {
          throw new ApiError(409, 'TICKET_CLOSED', 'El ticket esta cerrado; reabrelo para seguir conversando',
            { estadoActual: ticket.estado });
        }
        // El cliente no puede marcar un comentario humano como aviso de sistema: el
        // body no trae `esSistema`, se escribe siempre false.
        const comment = await tx.comentarioTicket.create({ data: { tenantId, ticketId,
          autorId: principal.id, autorNombre: await displayNameFor(tx, principal), autorTipo: principalAuthorType(principal), mensaje, esSistema: false } });

        const cas = await tx.ticket.updateMany({ where: { tenantId, id: ticketId, version: ticket.version }, data: { version: { increment: 1 } } });
        if (cas.count !== 1) throw new ApiError(409, 'CONFLICT', 'El ticket fue modificado por otra operacion, reintente');
        const updated = await tx.ticket.findUniqueOrThrow({ where: { tenantId_id: { tenantId, id: ticketId } } });

        // FCM audience per the matrix: only when the commenter is the reporting DESKTOP_CREDENTIAL, notify the assigned support user.
        let fcmTargets: Awaited<ReturnType<typeof supportFcmTargetsForUser>> = [];
        if (principal.kind === 'DESKTOP_CREDENTIAL' && ticket.asignadoA) {
          fcmTargets = await supportFcmTargetsForUser(tx, tenantId, ticket.asignadoA, 30 * 60 * 1000);
        }

        if (ticket.mantencionProgramada) {
          fcmTargets = (await Promise.all(ticket.asignaciones.filter(a => a.usuarioId !== principal.id)
            .map(a => supportFcmTargetsForUser(tx, tenantId, a.usuarioId, 30 * 60 * 1000)))).flat();
        }
        const ticketScopeSet = ticketScopes({ ...updated, asignaciones: ticket.asignaciones });
        await emitDomainEvents(tx, tenantId, context, actorFromPrincipal(principal), [{
          aggregateType: AggregateType.TICKET, aggregateId: String(updated.id), aggregateVersion: updated.version,
          type: DomainEventType.TicketChanged, changeKinds: ['commented'],
          beforeScopes: ticketScopeSet, afterScopes: ticketScopeSet,
          queryKeys: [queryKeys.ticketDetail(tenantId, updated.id)],
          payload: { ticketId: updated.id, comment },
          fcmTargets,
        }]);

        return successOutcome(comment, context.meta, 201);
      } });
  } catch (error) { return jsonError(toApiError(error)); }
}
