import { NextRequest } from 'next/server';
import { ClaseMantencion } from '@prisma/client';
import { registroWhere, resumenPorMes } from '@/lib/api/maintenance-command';
import { jsonError, jsonSuccess, toApiError } from '@/lib/api/rest';
import { authorize, requireTenant } from '@/lib/auth/authorize';
import { authenticateRequest } from '@/lib/auth/session';
import { etiquetaMes } from '@/lib/fechas';
import { prisma } from '@/lib/prisma';

export const dynamic = 'force-dynamic';

// GET /api/mantenciones/resumen - Agregados del panel de mantenciones (RF042)
export async function GET(req: NextRequest) {
  try {
    const principal = await authenticateRequest(req);
    const tenantId = requireTenant(principal);
    authorize(principal, 'SUPPORT_OR_ADMIN', { tenantId });

    const search = new URL(req.url).searchParams;
    const where = registroWhere(tenantId, search);

    const [total, porCategoria, porLaboratorio, porClase, porMes] = await Promise.all([
      prisma.registroMantencion.count({ where }),
      prisma.registroMantencion.groupBy({ by: ['categoriaId'], where, _count: { _all: true } }),
      prisma.registroMantencion.groupBy({ by: ['laboratorioId'], where, _count: { _all: true } }),
      prisma.registroMantencion.groupBy({ by: ['clase'], where, _count: { _all: true } }),
      resumenPorMes(tenantId, search),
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
      porMes: porMes.map(({ clave, cantidad }) => ({ clave, mes: etiquetaMes(`${clave}-01`), cantidad })),
    });
  } catch (error) {
    return jsonError(toApiError(error));
  }
}
