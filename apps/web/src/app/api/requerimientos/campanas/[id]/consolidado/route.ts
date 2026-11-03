import { NextRequest, NextResponse } from 'next/server';
import {
  agruparLineas,
  cargarRespuestasDeCampana,
  resumenConsolidado,
} from '@/lib/api/requirements-command';
import { ApiError, jsonError, jsonSuccess, toApiError } from '@/lib/api/rest';
import { numericId } from '@/lib/api/ticket-command';
import { authorize, requireTenant } from '@/lib/auth/authorize';
import { authenticateRequest } from '@/lib/auth/session';
import { encabezados, filasParaCsv } from '@/lib/export/columns';
import {
  buildCsv,
  CONTENT_TYPE_POR_FORMATO,
  contentDispositionAdjunto,
  nombreArchivoExport,
} from '@/lib/export/csv';
import {
  COLUMNAS_REQUERIMIENTOS_AGRUPADO,
  COLUMNAS_REQUERIMIENTOS_POR_ESPACIO,
  filasAgrupado,
  filasPorEspacio,
} from '@/lib/export/requerimientos-columns';
import { prisma } from '@/lib/prisma';

export const dynamic = 'force-dynamic';

/**
 * GET /api/requerimientos/campanas/[id]/consolidado - Todo el semestre junto,
 * en las dos vistas que pide la propuesta. Admin y soporte.
 *
 * - `porEspacio`: la respuesta de cada laboratorio y aula con sus líneas, para
 *   recorrer sala por sala.
 * - `agrupado`: las líneas iguales de varios espacios sumadas en una, con
 *   cuántos espacios la piden — el corte con que se compra o se instala una
 *   sola vez.
 *
 * `?format=csv` baja la vista elegida con `?vista=espacios|agrupado` como CSV,
 * reusando las primitivas de `lib/export` (mismo escape, mismo BOM, mismo
 * nombre de archivo con la institución y el día chileno) que
 * `/api/reportes/tickets/export`. El PDF no se genera todavía: ver el
 * comentario de cabecera de `lib/export/requerimientos-columns.ts`, donde está
 * escrito exactamente qué falta y cómo se enchufa.
 */
export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const principal = await authenticateRequest(req);
    const tenantId = requireTenant(principal);
    authorize(principal, 'REQUIREMENT_READ', { tenantId });
    const id = numericId(params.id, 'Campana ID');

    const search = new URL(req.url).searchParams;
    const vista = search.get('vista') ?? 'espacios';
    if (vista !== 'espacios' && vista !== 'agrupado') {
      throw new ApiError(400, 'BAD_REQUEST', 'vista debe ser espacios o agrupado');
    }
    // Solo CSV por ahora; cualquier otro valor es un 400 explícito en vez de
    // una descarga silenciosa en el formato equivocado.
    const formato = search.get('format');
    if (formato !== null && formato !== 'csv') {
      throw new ApiError(400, 'BAD_REQUEST', 'format solo acepta csv en este endpoint');
    }

    const campana = await prisma.campanaRequerimientos.findFirst({
      where: { tenantId, id },
      select: { id: true, periodo: true, estado: true, fechaApertura: true, fechaLimite: true, fechaCierre: true, version: true },
    });
    if (!campana) throw new ApiError(404, 'NOT_FOUND', 'Campana de requerimientos no encontrada');

    // Los espacios actuales de la institución, no solo los que tenían fila al
    // abrir la campaña. En una campaña viva, un espacio sin fila sale
    // PENDIENTE; en una cerrada sale NO_INCLUIDO, porque no formó parte de ese
    // semestre y no es una carga que alguien pueda completar.
    const porEspacio = await cargarRespuestasDeCampana(prisma, tenantId, campana);
    const agrupado = agruparLineas(porEspacio);

    if (formato === 'csv') {
      const tenant = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { slug: true } });
      const csv = vista === 'agrupado'
        ? buildCsv(
            encabezados(COLUMNAS_REQUERIMIENTOS_AGRUPADO),
            filasParaCsv(COLUMNAS_REQUERIMIENTOS_AGRUPADO, filasAgrupado(agrupado)),
          )
        : buildCsv(
            encabezados(COLUMNAS_REQUERIMIENTOS_POR_ESPACIO),
            filasParaCsv(COLUMNAS_REQUERIMIENTOS_POR_ESPACIO, filasPorEspacio(porEspacio)),
          );
      // El periodo va en el nombre del archivo: dos semestres de la misma
      // institución no se confunden en la carpeta de descargas.
      const base = `requerimientos-${vista}-${campana.periodo.replace(/[^a-zA-Z0-9-]/g, '')}`;
      return new NextResponse(csv, {
        headers: {
          'Content-Type': CONTENT_TYPE_POR_FORMATO.csv,
          'Content-Disposition': contentDispositionAdjunto(
            nombreArchivoExport(base, tenant?.slug ?? null, 'csv'),
          ),
        },
      });
    }

    return jsonSuccess({ campana, resumen: resumenConsolidado(porEspacio), porEspacio, agrupado });
  } catch (error) {
    return jsonError(toApiError(error));
  }
}
