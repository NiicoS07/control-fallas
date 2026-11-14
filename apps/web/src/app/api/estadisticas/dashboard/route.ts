import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { ApiError, jsonError, jsonSuccess, toApiError } from "@/lib/api/rest";
import { authenticateRequest } from "@/lib/auth/session";
import {
  resumenPorEstado,
  seriesDiarias,
  seriesMensuales,
  seriesSemanales,
} from "@/lib/estadisticas";

// GET /api/estadisticas/dashboard - Estadísticas avanzadas para dashboard (RF010)
export async function GET(req: NextRequest) {
  try {
    const principal = await authenticateRequest(req);
    if (!principal.tenantId)
      throw new ApiError(403, "FORBIDDEN", "Operacion no autorizada");

    const tipo = new URL(req.url).searchParams.get("tipo");
    if (tipo && tipo !== "FALLA" && tipo !== "SOLICITUD") {
      throw new ApiError(
        400,
        "BAD_REQUEST",
        "El tipo debe ser FALLA o SOLICITUD",
      );
    }

    // Obtener todos los tickets con relaciones
    const tickets = await prisma.ticket.findMany({
      where: {
        tenantId: principal.tenantId,
        ...(principal.kind === "DESKTOP_CREDENTIAL"
          ? { reportadoPor: principal.id }
          : {}),
        ...(tipo === "FALLA"
          ? {
              tipo: { in: ["FALLA", "MANTENCION"] },
              mantencionProgramada: false,
            }
          : tipo === "SOLICITUD"
            ? { tipo: "SOLICITUD" }
            : {}),
      },
      include: {
        itemsEquipo: {
          include: {
            equipo: {
              include: {
                tipo: true,
                laboratorio: {
                  include: {
                    piso: true,
                  },
                },
                aula: {
                  include: {
                    piso: true,
                  },
                },
              },
            },
          },
        },
      },
    });

    // Estadísticas básicas. El conteo es el mismo que usan las series, sólo que
    // sobre todos los tickets; las claves de la respuesta no cambian de nombre.
    const porEstado = resumenPorEstado(tickets);
    const totalTickets = porEstado.total;
    const ticketsPendientes = porEstado.pendientes;
    const ticketsEnRevision = porEstado.enRevision;
    const ticketsReparados = porEstado.reparados;
    const ticketsCerrados = porEstado.cerrados;
    const ticketsCancelados = porEstado.cancelados;

    // Calcular promedio de días de resolución
    const ticketsResueltos = tickets.filter(
      (t) => t.estado === "CERRADO" || t.estado === "REPARADO",
    );
    let promedioDiasResolucion = 0;
    if (ticketsResueltos.length > 0) {
      const totalDias = ticketsResueltos.reduce((acc, ticket) => {
        const fechaInicio = new Date(ticket.createdAt);
        const fechaFin = ticket.fechaCierre
          ? new Date(ticket.fechaCierre)
          : new Date();
        const dias = Math.floor(
          (fechaFin.getTime() - fechaInicio.getTime()) / (1000 * 60 * 60 * 24),
        );
        return acc + dias;
      }, 0);
      promedioDiasResolucion = Math.round(totalDias / ticketsResueltos.length);
    }

    // Estadísticas por piso
    const ticketsPorPiso: Record<string, number> = {};
    tickets.forEach((ticket) => {
      ticket.itemsEquipo.forEach((item) => {
        const piso =
          item.equipo?.laboratorio?.piso?.nombre ||
          item.equipo?.aula?.piso?.nombre ||
          "Sin piso";
        ticketsPorPiso[piso] = (ticketsPorPiso[piso] || 0) + 1;
      });
    });

    const pisos = Object.entries(ticketsPorPiso).map(([piso, cantidad]) => ({
      piso,
      cantidad,
    }));

    // Estadísticas por tipo de equipo
    const ticketsPorTipo: Record<string, number> = {};
    tickets.forEach((ticket) => {
      ticket.itemsEquipo.forEach((item) => {
        const tipo = item.equipo?.tipo?.nombre || "Sin tipo";
        ticketsPorTipo[tipo] = (ticketsPorTipo[tipo] || 0) + 1;
      });
    });

    const tipos = Object.entries(ticketsPorTipo)
      .map(([tipo, cantidad]) => ({ tipo, cantidad }))
      .sort((a, b) => b.cantidad - a.cantidad)
      .slice(0, 10); // Top 10

    // Estadísticas por ubicación (laboratorio/aula)
    const ticketsPorUbicacion: Record<string, number> = {};
    tickets.forEach((ticket) => {
      ticket.itemsEquipo.forEach((item) => {
        const ubicacion =
          item.equipo?.laboratorio?.nombre ||
          item.equipo?.aula?.nombre ||
          "Sin ubicación";
        ticketsPorUbicacion[ubicacion] =
          (ticketsPorUbicacion[ubicacion] || 0) + 1;
      });
    });

    const ubicaciones = Object.entries(ticketsPorUbicacion)
      .map(([ubicacion, cantidad]) => ({ ubicacion, cantidad }))
      .sort((a, b) => b.cantidad - a.cantidad)
      .slice(0, 10); // Top 10

    // Series de tiempo: 6 meses, 8 semanas y 14 días, en baldes de días
    // chilenos. Antes se armaban con `setHours`/`getDay`, o sea en la zona del
    // proceso: en un servidor en UTC un ticket de las 21:30 del 10 caía en la
    // barra del 11.
    const hoy = new Date();
    const estadisticasMensuales = seriesMensuales(tickets, hoy);
    const estadisticasSemanales = seriesSemanales(tickets, hoy);
    const estadisticasDiarias = seriesDiarias(tickets, hoy);

    // Distribución por estado
    const distribucionEstados = [
      {
        estado: "Pendientes",
        cantidad: ticketsPendientes,
        porcentaje:
          totalTickets > 0
            ? Math.round((ticketsPendientes / totalTickets) * 100)
            : 0,
      },
      {
        estado: tipo === "SOLICITUD" ? "En curso" : "En Revisión",
        cantidad: ticketsEnRevision,
        porcentaje:
          totalTickets > 0
            ? Math.round((ticketsEnRevision / totalTickets) * 100)
            : 0,
      },
      {
        estado: tipo === "SOLICITUD" ? "Completadas" : "Reparados",
        cantidad: ticketsReparados,
        porcentaje:
          totalTickets > 0
            ? Math.round((ticketsReparados / totalTickets) * 100)
            : 0,
      },
      {
        estado: "Cerrados",
        cantidad: ticketsCerrados,
        porcentaje:
          totalTickets > 0
            ? Math.round((ticketsCerrados / totalTickets) * 100)
            : 0,
      },
      {
        estado: "Cancelados",
        cantidad: ticketsCancelados,
        porcentaje:
          totalTickets > 0
            ? Math.round((ticketsCancelados / totalTickets) * 100)
            : 0,
      },
    ];

    return jsonSuccess({
      // Estadísticas generales
      totalTickets,
      ticketsPendientes,
      ticketsEnRevision,
      ticketsReparados,
      ticketsCerrados,
      ticketsCancelados,
      promedioDiasResolucion,

      // Estadísticas avanzadas
      pisos,
      tipos,
      ubicaciones,
      estadisticasMensuales,
      estadisticasSemanales,
      estadisticasDiarias,
      distribucionEstados,
    });
  } catch (error) {
    return jsonError(toApiError(error));
  }
}
