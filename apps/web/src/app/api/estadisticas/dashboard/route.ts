import { NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { ApiError, jsonError, jsonSuccess, toApiError } from '@/lib/api/rest';
import { authenticateRequest } from '@/lib/auth/session';

// GET /api/estadisticas/dashboard - Estadísticas avanzadas para dashboard (RF010)
export async function GET(req: NextRequest) {
  try {
    const principal = await authenticateRequest(req);
    if (!principal.tenantId) throw new ApiError(403, 'FORBIDDEN', 'Operacion no autorizada');

    // Obtener todos los tickets con relaciones
    const tickets = await prisma.ticket.findMany({
      where: { tenantId: principal.tenantId, ...(principal.kind === 'DESKTOP_CREDENTIAL' ? { reportadoPor: principal.id } : {}) },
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

    // Estadísticas básicas
    const totalTickets = tickets.length;
    const ticketsPendientes = tickets.filter(t => t.estado === 'PENDIENTE').length;
    const ticketsEnRevision = tickets.filter(t => t.estado === 'EN_REVISION').length;
    const ticketsReparados = tickets.filter(t => t.estado === 'REPARADO').length;
    const ticketsCerrados = tickets.filter(t => t.estado === 'CERRADO').length;
    const ticketsCancelados = tickets.filter(t => t.estado === 'CANCELADO').length;

    // Calcular promedio de días de resolución
    const ticketsResueltos = tickets.filter(t => t.estado === 'CERRADO' || t.estado === 'REPARADO');
    let promedioDiasResolucion = 0;
    if (ticketsResueltos.length > 0) {
      const totalDias = ticketsResueltos.reduce((acc, ticket) => {
        const fechaInicio = new Date(ticket.createdAt);
        const fechaFin = ticket.fechaCierre ? new Date(ticket.fechaCierre) : new Date();
        const dias = Math.floor((fechaFin.getTime() - fechaInicio.getTime()) / (1000 * 60 * 60 * 24));
        return acc + dias;
      }, 0);
      promedioDiasResolucion = Math.round(totalDias / ticketsResueltos.length);
    }

    // Estadísticas por piso
    const ticketsPorPiso: Record<string, number> = {};
    tickets.forEach(ticket => {
      ticket.itemsEquipo.forEach(item => {
        const piso = item.equipo?.laboratorio?.piso?.nombre ||
                    item.equipo?.aula?.piso?.nombre ||
                    'Sin piso';
        ticketsPorPiso[piso] = (ticketsPorPiso[piso] || 0) + 1;
      });
    });

    const pisos = Object.entries(ticketsPorPiso).map(([piso, cantidad]) => ({
      piso,
      cantidad,
    }));

    // Estadísticas por tipo de equipo
    const ticketsPorTipo: Record<string, number> = {};
    tickets.forEach(ticket => {
      ticket.itemsEquipo.forEach(item => {
        const tipo = item.equipo?.tipo?.nombre || 'Sin tipo';
        ticketsPorTipo[tipo] = (ticketsPorTipo[tipo] || 0) + 1;
      });
    });

    const tipos = Object.entries(ticketsPorTipo)
      .map(([tipo, cantidad]) => ({ tipo, cantidad }))
      .sort((a, b) => b.cantidad - a.cantidad)
      .slice(0, 10); // Top 10

    // Estadísticas por ubicación (laboratorio/aula)
    const ticketsPorUbicacion: Record<string, number> = {};
    tickets.forEach(ticket => {
      ticket.itemsEquipo.forEach(item => {
        const ubicacion = item.equipo?.laboratorio?.nombre ||
                         item.equipo?.aula?.nombre ||
                         'Sin ubicación';
        ticketsPorUbicacion[ubicacion] = (ticketsPorUbicacion[ubicacion] || 0) + 1;
      });
    });

    const ubicaciones = Object.entries(ticketsPorUbicacion)
      .map(([ubicacion, cantidad]) => ({ ubicacion, cantidad }))
      .sort((a, b) => b.cantidad - a.cantidad)
      .slice(0, 10); // Top 10

    // Estadísticas mensuales (últimos 6 meses)
    const hoy = new Date();
    const mesesAtras = 6;
    const estadisticasMensuales = [];
    const semanasAtras = 8;
    const estadisticasSemanales = [];
    const diasAtras = 14;
    const estadisticasDiarias = [];

    for (let i = mesesAtras - 1; i >= 0; i--) {
      const fecha = new Date(hoy.getFullYear(), hoy.getMonth() - i, 1);
      const mesInicio = new Date(fecha.getFullYear(), fecha.getMonth(), 1);
      const mesFin = new Date(fecha.getFullYear(), fecha.getMonth() + 1, 0, 23, 59, 59);

      const ticketsDelMes = tickets.filter(t => {
        const fechaTicket = new Date(t.createdAt);
        return fechaTicket >= mesInicio && fechaTicket <= mesFin;
      });

      const mes = fecha.toLocaleDateString('es-CL', { month: 'short', year: 'numeric' });

      estadisticasMensuales.push({
        mes,
        total: ticketsDelMes.length,
        pendientes: ticketsDelMes.filter(t => t.estado === 'PENDIENTE').length,
        enRevision: ticketsDelMes.filter(t => t.estado === 'EN_REVISION').length,
        reparados: ticketsDelMes.filter(t => t.estado === 'REPARADO').length,
        cerrados: ticketsDelMes.filter(t => t.estado === 'CERRADO').length,
        cancelados: ticketsDelMes.filter(t => t.estado === 'CANCELADO').length,
      });
    }

    // Estadísticas semanales (últimas 8 semanas)
    for (let i = semanasAtras - 1; i >= 0; i--) {
      const fecha = new Date(hoy);
      fecha.setHours(0, 0, 0, 0);
      // Ajustar al lunes de la semana
      const diaSemana = (fecha.getDay() + 6) % 7; // lunes = 0
      const semanaInicio = new Date(fecha);
      semanaInicio.setDate(fecha.getDate() - diaSemana - i * 7);
      const semanaFin = new Date(semanaInicio);
      semanaFin.setDate(semanaInicio.getDate() + 6);
      semanaFin.setHours(23, 59, 59, 999);

      const ticketsSemana = tickets.filter(t => {
        const fechaTicket = new Date(t.createdAt);
        return fechaTicket >= semanaInicio && fechaTicket <= semanaFin;
      });

      const label = `${semanaInicio.toLocaleDateString('es-CL', { day: '2-digit', month: '2-digit' })} - ${semanaFin.toLocaleDateString('es-CL', { day: '2-digit', month: '2-digit' })}`;

      estadisticasSemanales.push({
        semana: label,
        total: ticketsSemana.length,
        pendientes: ticketsSemana.filter(t => t.estado === 'PENDIENTE').length,
        enRevision: ticketsSemana.filter(t => t.estado === 'EN_REVISION').length,
        reparados: ticketsSemana.filter(t => t.estado === 'REPARADO').length,
        cerrados: ticketsSemana.filter(t => t.estado === 'CERRADO').length,
        cancelados: ticketsSemana.filter(t => t.estado === 'CANCELADO').length,
      });
    }

    // Estadísticas diarias (últimos 14 días)
    for (let i = diasAtras - 1; i >= 0; i--) {
      const diaInicio = new Date(hoy);
      diaInicio.setHours(0, 0, 0, 0);
      diaInicio.setDate(diaInicio.getDate() - i);
      const diaFin = new Date(diaInicio);
      diaFin.setHours(23, 59, 59, 999);

      const ticketsDia = tickets.filter(t => {
        const fechaTicket = new Date(t.createdAt);
        return fechaTicket >= diaInicio && fechaTicket <= diaFin;
      });

      const label = diaInicio.toLocaleDateString('es-CL', { day: '2-digit', month: '2-digit' });

      estadisticasDiarias.push({
        dia: label,
        total: ticketsDia.length,
        pendientes: ticketsDia.filter(t => t.estado === 'PENDIENTE').length,
        enRevision: ticketsDia.filter(t => t.estado === 'EN_REVISION').length,
        reparados: ticketsDia.filter(t => t.estado === 'REPARADO').length,
        cerrados: ticketsDia.filter(t => t.estado === 'CERRADO').length,
        cancelados: ticketsDia.filter(t => t.estado === 'CANCELADO').length,
      });
    }

    // Distribución por estado
    const distribucionEstados = [
      { estado: 'Pendientes', cantidad: ticketsPendientes, porcentaje: totalTickets > 0 ? Math.round((ticketsPendientes / totalTickets) * 100) : 0 },
      { estado: 'En Revisión', cantidad: ticketsEnRevision, porcentaje: totalTickets > 0 ? Math.round((ticketsEnRevision / totalTickets) * 100) : 0 },
      { estado: 'Reparados', cantidad: ticketsReparados, porcentaje: totalTickets > 0 ? Math.round((ticketsReparados / totalTickets) * 100) : 0 },
      { estado: 'Cerrados', cantidad: ticketsCerrados, porcentaje: totalTickets > 0 ? Math.round((ticketsCerrados / totalTickets) * 100) : 0 },
      { estado: 'Cancelados', cantidad: ticketsCancelados, porcentaje: totalTickets > 0 ? Math.round((ticketsCancelados / totalTickets) * 100) : 0 },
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
