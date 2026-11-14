import { esTicketCerrado } from "@/lib/tickets/estados";
import { desktopSpaceSelect } from '@/lib/api/desktop-space-metadata';
import { NextRequest } from 'next/server';
import { RolUsuario } from '@prisma/client';
import { ApiError, jsonError, jsonSuccess, toApiError } from '@/lib/api/rest';
import { authenticateRequest } from '@/lib/auth/session';
import { prisma } from '@/lib/prisma';

export async function GET(req: NextRequest) {
  try {
    const principal = await authenticateRequest(req);
    if (!principal.tenantId) throw new ApiError(403, 'FORBIDDEN', 'Operacion no autorizada');
    const equipment = await prisma.equipo.findMany({
      where: { tenantId: principal.tenantId, ticketItems: { some: {} }, ...(principal.kind === 'DESKTOP_CREDENTIAL' ? { laboratorio: { is: { credencialDocente: { is: { id: principal.id } } } } } : {}) },
      include: { tipo: true, marca: true, modelo: true, laboratorio: principal.kind === 'DESKTOP_CREDENTIAL' ? { select: desktopSpaceSelect } : true, aula: principal.kind === 'DESKTOP_CREDENTIAL' ? { select: desktopSpaceSelect } : true,
        credencialDocente: { select: { id: true, username: true, descripcion: true } },
        historial: { orderBy: { fecha: 'desc' }, take: 1 },
        ticketItems: { ...(principal.kind === 'DESKTOP_CREDENTIAL' ? { where: { ticket: { tenantId: principal.tenantId, reportadoPor: principal.id } } } : {}), select: { id: true, ticket: { select: { id: true, estado: true } } } },
        _count: { select: { historial: true } } },
      orderBy: { id: 'desc' },
    });

    // Igual que en el detalle, las mantenciones son un registro interno: una
    // credencial docente no las cuenta ni las ve.
    const seesMaintenance =
      principal.kind === 'USER' &&
      (principal.role === RolUsuario.ADMIN || principal.role === RolUsuario.SOPORTE_TECNICO);
    const maintenance = seesMaintenance && equipment.length
      ? await prisma.registroMantencion.findMany({
          where: { tenantId: principal.tenantId, equipoId: { in: equipment.map(({ id }) => id) } },
          orderBy: [{ fechaRealizacion: 'desc' }, { id: 'desc' }],
          select: { equipoId: true, fechaRealizacion: true, clase: true },
        })
      : [];
    const maintenanceByEquipment = new Map<number, { total: number; ultima: Date; clase: string }>();
    for (const row of maintenance) {
      if (row.equipoId === null) continue;
      const actual = maintenanceByEquipment.get(row.equipoId);
      // La consulta viene ordenada por fecha desc, así que la primera que entra
      // por equipo es la más reciente.
      if (actual) actual.total += 1;
      else maintenanceByEquipment.set(row.equipoId, { total: 1, ultima: row.fechaRealizacion, clase: row.clase });
    }

    /**
     * `estadisticas` es la forma que las pantallas de historial ya esperaban y
     * que esta ruta nunca devolvía: sin ella, `estadisticas.ticketsAbiertos`
     * reventaba el render en cuanto había un equipo en la lista.
     *
     * `totalHistorial` suma los eventos del equipo y sus mantenciones, para que
     * el «N eventos» del listado cuadre con el «Historial Completo (N)» del
     * detalle, que intercala las dos fuentes (RF033).
     */
    const enriched = equipment.map((item) => {
      const mantenciones = maintenanceByEquipment.get(item.id);
      const ultimoEvento = item.historial[0];
      const masReciente =
        mantenciones && (!ultimoEvento || mantenciones.ultima > ultimoEvento.fecha)
          ? { accion: `Mantención (${mantenciones.clase})`, fecha: mantenciones.ultima }
          : ultimoEvento
            ? { accion: ultimoEvento.accion, fecha: ultimoEvento.fecha }
            : null;
      const ticketsAbiertos = item.ticketItems.filter(
        ({ ticket }) => !esTicketCerrado(ticket.estado),
      ).length;
      return {
        ...item,
        estadisticas: {
          totalHistorial: item._count.historial + (mantenciones?.total ?? 0),
          totalEventos: item._count.historial,
          totalMantenciones: mantenciones?.total ?? 0,
          ultimaAccion: masReciente?.accion,
          ultimaFecha: masReciente?.fecha,
          ticketsTotal: item.ticketItems.length,
          ticketsAbiertos,
        },
      };
    });

    return jsonSuccess(enriched);
  } catch (error) { return jsonError(toApiError(error)); }
}
