import { esTicketCerrado } from "@/lib/tickets/estados";
import { desktopSpaceSelect } from '@/lib/api/desktop-space-metadata';
import { NextRequest } from 'next/server';
import { RolUsuario } from '@prisma/client';
import { ApiError, jsonError, jsonSuccess, toApiError } from '@/lib/api/rest';
import { numericId } from '@/lib/api/ticket-command';
import { authorize } from '@/lib/auth/authorize';
import { authenticateRequest } from '@/lib/auth/session';
import { prisma } from '@/lib/prisma';
import { resolverNombresUsuarios } from '@/lib/usuarios/nombres';

export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const principal = await authenticateRequest(req);
    const id = numericId(params.id, 'Equipo ID');
    const equipment = await prisma.equipo.findUnique({ where: { id }, include: {
      tipo: true, marca: true, modelo: true, laboratorio: principal.kind === 'DESKTOP_CREDENTIAL' ? { select: desktopSpaceSelect } : { include: { piso: true } }, aula: principal.kind === 'DESKTOP_CREDENTIAL' ? { select: desktopSpaceSelect } : { include: { piso: true } },
      credencialDocente: { select: { id: true, username: true, descripcion: true } },
      historial: { orderBy: { fecha: 'desc' } },
      ticketItems: { ...(principal.kind === 'DESKTOP_CREDENTIAL' ? { where: { ticket: { reportadoPor: principal.id, tenantId: principal.tenantId! } } } : {}), include: { ticket: { include: { comentarios: { orderBy: { createdAt: 'desc' }, take: 3 } } }, tipoFalla: true }, orderBy: { createdAt: 'desc' } },
    } });
    if (!equipment) throw new ApiError(404, 'NOT_FOUND', 'Equipo no encontrado');
    authorize(principal, 'EQUIPMENT_READ', equipment);

    // El historial del equipo incluye las mantenciones que soporte anotó
    // (RF033 + RF040). Es un registro interno: una credencial docente lee el
    // detalle de su propio equipo, pero no ve el trabajo interno de soporte.
    const seesMaintenance =
      principal.kind === 'USER' &&
      (principal.role === RolUsuario.ADMIN || principal.role === RolUsuario.SOPORTE_TECNICO);
    const maintenance = seesMaintenance
      ? await prisma.registroMantencion.findMany({
          where: { tenantId: equipment.tenantId, equipoId: id },
          orderBy: [{ fechaRealizacion: 'desc' }, { id: 'desc' }],
          select: {
            id: true, clase: true, descripcion: true, fechaRealizacion: true,
            autorId: true, autorNombre: true, ticketId: true,
            categoria: { select: { id: true, nombre: true } },
          },
        })
      : [];

    const nombres = await resolverNombresUsuarios(equipment.tenantId, [
      ...maintenance.map((row) => row.autorId),
      ...equipment.ticketItems.flatMap(({ ticket }) => [
        ticket.asignadoA,
        ticket.reportadoPor,
        ...ticket.comentarios.map((comment) => comment.autorId),
      ]),
    ]);
    const tickets = equipment.ticketItems.map((item) => ({
      ...item,
      ticket: {
        ...item.ticket,
        asignadoANombre: (item.ticket.asignadoA && nombres.get(item.ticket.asignadoA)) || item.ticket.asignadoANombre,
        reportadoPorNombre: (item.ticket.reportadoPor && nombres.get(item.ticket.reportadoPor)) || item.ticket.reportadoPorNombre,
        comentarios: item.ticket.comentarios.map((comment) => ({
          ...comment,
          autorNombre: (comment.autorId && nombres.get(comment.autorId)) || comment.autorNombre,
        })),
      },
    }));
    const maintenanceActual = maintenance.map((row) => ({
      ...row,
      autorNombre: (row.autorId && nombres.get(row.autorId)) || row.autorNombre,
    }));
    const openTickets = tickets.filter(
      ({ ticket }) => !esTicketCerrado(ticket.estado),
    ).length;
    return jsonSuccess({ equipment: { ...equipment, ticketItems: tickets }, maintenance: maintenanceActual, statistics: {
      historyCount: equipment.historial.length, ticketCount: tickets.length,
      openTickets,
      closedTickets: tickets.length - openTickets,
      // El panel de estadísticas de la vista de detalle pedía estos dos
      // contadores desde antes, pero la API nunca los devolvía.
      statusChanges: equipment.historial.filter((row) => row.accion.startsWith('CAMBIO_ESTADO')).length,
      reportedFailures: equipment.historial.filter((row) => row.estadoTecnicoNuevo === 'FALLA_REPORTADA').length,
      // El tile «Reparaciones» de la vista existía desde antes, pero la API
      // nunca envió el dato. Son los items de ticket que llegaron a REPARADO
      // (mark_resolved) para este equipo, más las reparaciones que soporte
      // anotó por su cuenta. No se cuenta por `estadoTecnicoNuevo` del
      // historial porque el equipo vuelve a pasar a 'OK' al cerrar el
      // ticket: contar por el Item evita depender de en qué estadoTecnico
      // quedó el equipo en ese momento.
      repairs:
        tickets.filter((item) => item.estado === 'REPARADO').length +
        maintenance.filter((row) => row.clase === 'REPARACION').length,
      maintenanceCount: maintenance.length,
    } });
  } catch (error) { return jsonError(toApiError(error)); }
}
