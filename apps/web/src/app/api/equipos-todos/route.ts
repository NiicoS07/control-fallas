import { esTicketCerrado } from "@/lib/tickets/estados";
import { desktopSpaceSelect } from '@/lib/api/desktop-space-metadata';
import { NextRequest } from 'next/server';
import { ApiError, jsonError, jsonSuccess, toApiError } from '@/lib/api/rest';
import { authenticateRequest } from '@/lib/auth/session';
import { prisma } from '@/lib/prisma';

export async function GET(req: NextRequest) {
  try {
    const principal = await authenticateRequest(req);
    if (!principal.tenantId) throw new ApiError(403, 'FORBIDDEN', 'Operacion no autorizada');
    const equipment = await prisma.equipo.findMany({
      where: { tenantId: principal.tenantId, ...(principal.kind === 'DESKTOP_CREDENTIAL' ? { laboratorio: { is: { credencialDocente: { is: { id: principal.id } } } } } : {}) },
      include: { tipo: true, marca: true, modelo: true, laboratorio: principal.kind === 'DESKTOP_CREDENTIAL' ? { select: desktopSpaceSelect } : true, aula: principal.kind === 'DESKTOP_CREDENTIAL' ? { select: desktopSpaceSelect } : true,
        credencialDocente: { select: { id: true, username: true, descripcion: true } },
        historial: { orderBy: { fecha: 'desc' }, take: 1 },
        ticketItems: { ...(principal.kind === 'DESKTOP_CREDENTIAL' ? { where: { ticket: { tenantId: principal.tenantId, reportadoPor: principal.id } } } : {}), select: { id: true, ticket: { select: { id: true, estado: true } } } },
        _count: { select: { historial: true } } },
      orderBy: { id: 'desc' },
    });
    // El buscador de equipos lee `estadisticas` de cada equipo; sin ella
    // `estadisticas.ticketsAbiertos` reventaba el render. Mismo contrato que
    // /api/equipos-historial, sin las mantenciones (esta lista no las cuenta).
    const enriched = equipment.map((item) => {
      const ultimoEvento = item.historial[0];
      return {
        ...item,
        estadisticas: {
          totalHistorial: item._count.historial,
          ultimaAccion: ultimoEvento?.accion,
          ultimaFecha: ultimoEvento?.fecha,
          ticketsTotal: item.ticketItems.length,
          ticketsAbiertos: item.ticketItems.filter(({ ticket }) => !esTicketCerrado(ticket.estado)).length,
        },
      };
    });
    return jsonSuccess(enriched);
  } catch (error) { return jsonError(toApiError(error)); }
}
