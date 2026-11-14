import { NextRequest } from 'next/server';
import { ApiError, jsonError, jsonSuccess, toApiError } from '@/lib/api/rest';
import { authenticateRequest } from '@/lib/auth/session';
import { parsePrioridad, parseTipoReporte } from '@/lib/api/ticket-clasificacion';
import { prisma } from "@/lib/prisma";
import { resolverNombresUsuarios } from "@/lib/usuarios/nombres";

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function GET(req: NextRequest) {
  try {
    const principal = await authenticateRequest(req);
    if (!principal.tenantId) throw new ApiError(403, 'FORBIDDEN', 'Operacion no autorizada');
    // Mismos filtros opcionales que GET /api/tickets, para que el listado de
    // inicio pueda filtrar por clasificacion (RF039/RF043).
    const { searchParams } = new URL(req.url);
    const tipo = parseTipoReporte(searchParams.get('tipo'));
    const prioridad = parsePrioridad(searchParams.get('prioridad'));
    const tickets = await prisma.ticket.findMany({
      where: {
        tenantId: principal.tenantId,
        ...(principal.kind === 'DESKTOP_CREDENTIAL' ? { reportadoPor: principal.id } : {}),
        ...(tipo ? { tipo } : {}),
        ...(prioridad ? { prioridad } : {}),
      },
      take: 20, orderBy: { createdAt: 'desc' },
      include: { itemsEquipo: { include: { equipo: { include: { laboratorio: true, tipo: true } }, tipoFalla: true } } },
    });
    const nombres = await resolverNombresUsuarios(principal.tenantId, tickets.flatMap((ticket) => [ticket.asignadoA, ticket.reportadoPor]));
    return jsonSuccess(tickets.map((ticket) => ({
      id: ticket.id, titulo: ticket.titulo, descripcion: ticket.descripcion, estado: ticket.estado,
      tipo: ticket.tipo, prioridad: ticket.prioridad,
      asignadoANombre: (ticket.asignadoA && nombres.get(ticket.asignadoA)) || ticket.asignadoANombre,
      laboratorio: ticket.itemsEquipo[0]?.equipo.laboratorio?.nombre ?? 'Sin asignar',
      laboratorioId: ticket.itemsEquipo[0]?.equipo.laboratorioId,
      tipoEquipo: ticket.itemsEquipo[0]?.equipo.tipo.nombre ?? 'Desconocido',
      tipoFalla: ticket.itemsEquipo[0]?.tipoFalla?.nombre ?? 'No especificado',
      cantidadEquipos: ticket.itemsEquipo.length, createdAt: ticket.createdAt,
      reportadoPor: (ticket.reportadoPor && nombres.get(ticket.reportadoPor)) || ticket.reportadoPorNombre || 'Desconocido',
    })), { headers: { 'cache-control': 'no-store' } });
  } catch (error) { return jsonError(toApiError(error)); }
}
