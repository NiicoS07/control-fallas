import { NextRequest } from 'next/server';
import { ClaseMantencion } from '@prisma/client';
import { mesChileno } from '@/lib/api/dia-chile';
import { registroWhere } from '@/lib/api/maintenance-command';
import { jsonError, jsonSuccess, toApiError } from '@/lib/api/rest';
import { authorize, requireTenant } from '@/lib/auth/authorize';
import { authenticateRequest } from '@/lib/auth/session';
import { prisma } from '@/lib/prisma';

export const dynamic = 'force-dynamic';

/** `2026-10` -> `oct 2026`, con el mismo formato que usa /estadisticas. */
function etiquetaMes(clave: string): string {
  const [year, month] = clave.split('-').map(Number);
  return new Date(year, month - 1, 1).toLocaleDateString('es-CL', { month: 'short', year: 'numeric' });
}

// GET /api/mantenciones/resumen - Agregados del panel de mantenciones (RF042)
export async function GET(req: NextRequest) {
  try {
    const principal = await authenticateRequest(req);
    const tenantId = requireTenant(principal);
    authorize(principal, 'SUPPORT_OR_ADMIN', { tenantId });

    const where = registroWhere(tenantId, new URL(req.url).searchParams);

    // Los conteos por categoría, laboratorio y clase salen de groupBy; el
    // agrupado por mes lo hace Postgres mal con `fechaRealizacion` cruda
    // (agruparía por instante), así que se arma en memoria desde las fechas.
    // DEUDA: este `findMany` trae una fila por registro, no por grupo, y sin
    // rango de fechas es el historial completo del tenant. Hoy el panel siempre
    // manda un rango de 6 meses, así que no duele; la salida es un
    // `$queryRaw` con `date_trunc('month', "fechaRealizacion" AT TIME ZONE
    // 'America/Santiago')`, que deja el agrupado y la zona dentro de Postgres.
    const [total, porCategoria, porLaboratorio, porClase, fechas] = await Promise.all([
      prisma.registroMantencion.count({ where }),
      prisma.registroMantencion.groupBy({ by: ['categoriaId'], where, _count: { _all: true } }),
      prisma.registroMantencion.groupBy({ by: ['laboratorioId'], where, _count: { _all: true } }),
      prisma.registroMantencion.groupBy({ by: ['clase'], where, _count: { _all: true } }),
      prisma.registroMantencion.findMany({ where, select: { fechaRealizacion: true } }),
    ]);

    const [categorias, laboratorios] = await Promise.all([
      prisma.categoriaMantencion.findMany({
        where: { tenantId, id: { in: porCategoria.map((row) => row.categoriaId) } },
        select: { id: true, nombre: true },
      }),
      prisma.laboratorio.findMany({
        where: { tenantId, id: { in: porLaboratorio.map((row) => row.laboratorioId) } },
        select: { id: true, nombre: true, numero: true },
      }),
    ]);
    const categoriaPorId = new Map(categorias.map((row) => [row.id, row]));
    const laboratorioPorId = new Map(laboratorios.map((row) => [row.id, row]));

    const mesPorClave = new Map<string, number>();
    for (const { fechaRealizacion } of fechas) {
      const clave = mesChileno(fechaRealizacion);
      mesPorClave.set(clave, (mesPorClave.get(clave) ?? 0) + 1);
    }

    return jsonSuccess({
      total,
      porCategoria: porCategoria
        .map((row) => ({
          categoriaId: row.categoriaId,
          categoria: categoriaPorId.get(row.categoriaId)?.nombre ?? 'Sin categoria',
          cantidad: row._count._all,
        }))
        .sort((a, b) => b.cantidad - a.cantidad),
      porLaboratorio: porLaboratorio
        .map((row) => {
          const laboratorio = laboratorioPorId.get(row.laboratorioId);
          return {
            laboratorioId: row.laboratorioId,
            laboratorio: laboratorio
              ? `${laboratorio.nombre}${laboratorio.numero ? ` (${laboratorio.numero})` : ''}`
              : 'Sin laboratorio',
            cantidad: row._count._all,
          };
        })
        .sort((a, b) => b.cantidad - a.cantidad),
      porClase: Object.values(ClaseMantencion).map((clase) => ({
        clase,
        cantidad: porClase.find((row) => row.clase === clase)?._count._all ?? 0,
      })),
      porMes: [...mesPorClave.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([clave, cantidad]) => ({ clave, mes: etiquetaMes(clave), cantidad })),
    });
  } catch (error) {
    return jsonError(toApiError(error));
  }
}
