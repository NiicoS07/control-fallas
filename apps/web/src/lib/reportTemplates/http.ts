/**
 * Lógica de las rutas de plantilla de reporte (RF045), compartida por la
 * ruta de superadmin (`platform/institutions/[id]/report-templates/[tipo]`)
 * y la del admin de la institución sobre su propio tenant
 * (`admin/report-templates/[tipo]`). Cada ruta resuelve el `tenantId` y el
 * `principal` a su manera (superadmin vs. `authorize('ADMIN', ...)`) y le
 * pasa el resultado a estas funciones; acá no hay autorización.
 */

import { NextRequest, NextResponse } from 'next/server';
import { PrincipalKind } from '@prisma/client';
import { withIdempotency } from '@/lib/api/idempotency';
import { ApiError, jsonError, jsonSuccess, successOutcome, toApiError } from '@/lib/api/rest';
import { prisma } from '@/lib/prisma';
import type { AuthenticatedPrincipal } from '@/lib/auth/session';
import { DEFAULT_BRANDING } from '@/lib/branding/defaults';
import {
  COLUMNAS_HISTORIAL_EQUIPOS,
  COLUMNAS_TICKETS,
  columnasPorClaves,
} from '@/lib/export/columns';
import { filasFicticiasHistorialEquipos, filasFicticiasTickets } from './datosFicticios';
import { elegirAssetLogoPdf, resolverLogoParaPdf } from './logoPdf';
import { generarPdfConPlantilla } from './pdfPlantilla';
import { guardarPlantilla, obtenerPlantilla } from './servicio';
import {
  CLAVES_COLUMNAS,
  TITULO_POR_DEFECTO,
  esTipoReportePlantilla,
  type TipoReportePlantilla,
} from './tipos';
import { parseExpectedVersion, parsePlantillaInput } from './validacion';

function columnasDisponiblesDe(tipo: TipoReportePlantilla) {
  const columnas = tipo === 'TICKETS' ? COLUMNAS_TICKETS : COLUMNAS_HISTORIAL_EQUIPOS;
  return columnas.map((c) => ({ key: c.key, header: c.header }));
}

function plantillaAJson(plantilla: Awaited<ReturnType<typeof obtenerPlantilla>>) {
  if (!plantilla) return null;
  return {
    titulo: plantilla.titulo,
    encabezadoTexto: plantilla.encabezadoTexto,
    pieTexto: plantilla.pieTexto,
    mostrarLogo: plantilla.mostrarLogo,
    columnas: plantilla.columnas,
    orientacion: plantilla.orientacion,
    version: plantilla.version,
  };
}

export function parseTipoOr404(tipoRaw: string): TipoReportePlantilla {
  const tipo = tipoRaw.toUpperCase().replace(/-/g, '_');
  if (!esTipoReportePlantilla(tipo)) {
    throw new ApiError(404, 'NOT_FOUND', 'Tipo de reporte no encontrado');
  }
  return tipo;
}

export async function handleGetPlantilla(tenantId: string, tipo: TipoReportePlantilla) {
  try {
    const plantilla = await obtenerPlantilla(prisma, tenantId, tipo);
    return jsonSuccess({
      tipo,
      plantilla: plantillaAJson(plantilla),
      columnasDisponibles: columnasDisponiblesDe(tipo),
      tituloPorDefecto: TITULO_POR_DEFECTO[tipo],
    });
  } catch (error) {
    return jsonError(toApiError(error));
  }
}

export async function handlePutPlantilla(
  req: NextRequest,
  principal: AuthenticatedPrincipal,
  tenantId: string,
  tipo: TipoReportePlantilla,
) {
  try {
    const body = await req.json().catch(() => ({}));
    const input = parsePlantillaInput(body, tipo);
    const expectedVersion = parseExpectedVersion(body.expectedTemplateVersion);

    return withIdempotency({
      request: req,
      routeId: 'reportTemplate.publish',
      principalKind: PrincipalKind.USER,
      principalId: principal.id,
      body: { tipo, expectedVersion, ...input },
      execute: async (tx, context) => {
        const saved = await guardarPlantilla(tx, context, {
          tenantId,
          tipo,
          expectedVersion,
          principal,
          ...input,
        });
        return successOutcome(plantillaAJson(saved), context.meta, 200);
      },
    });
  } catch (error) {
    return jsonError(toApiError(error));
  }
}

/**
 * Vista previa (RF045, alcance 2): un PDF de muestra con datos ficticios que
 * refleja el borrador que se está editando, no lo ya guardado — para que el
 * botón "Vista previa PDF" sirva antes de publicar. No persiste nada.
 */
export async function handlePreviewPlantilla(
  req: NextRequest,
  tenantId: string,
  tipo: TipoReportePlantilla,
) {
  try {
    const body = await req.json().catch(() => ({}));
    const input = parsePlantillaInput(body, tipo);

    const tenant = await prisma.tenant.findUnique({
      where: { id: tenantId },
      select: {
        branding: {
          select: {
            primaryColor: true,
            logoAsset: { select: { bytes: true, mimeType: true } },
            logoPngAsset: { select: { bytes: true, mimeType: true } },
          },
        },
      },
    });

    const { logo, aviso } = resolverLogoParaPdf(input.mostrarLogo ? elegirAssetLogoPdf(tenant?.branding) : null);
    const colorPrimario = tenant?.branding?.primaryColor ?? DEFAULT_BRANDING.primaryColor;

    const buffer = tipo === 'TICKETS'
      ? (() => {
        const filas = filasFicticiasTickets();
        return generarPdfConPlantilla({
          titulo: input.titulo,
          encabezadoTexto: input.encabezadoTexto,
          pieTexto: input.pieTexto,
          orientacion: input.orientacion,
          columnas: columnasPorClaves(COLUMNAS_TICKETS, input.columnas),
          filas,
          totalLabel: `Total de tickets: ${filas.length} (muestra)`,
          colorPrimario,
          logo,
        });
      })()
      : (() => {
        const filas = filasFicticiasHistorialEquipos();
        return generarPdfConPlantilla({
          titulo: input.titulo,
          encabezadoTexto: input.encabezadoTexto,
          pieTexto: input.pieTexto,
          orientacion: input.orientacion,
          columnas: columnasPorClaves(COLUMNAS_HISTORIAL_EQUIPOS, input.columnas),
          filas,
          totalLabel: `Total de registros: ${filas.length} (muestra)`,
          colorPrimario,
          logo,
        });
      })();

    return new NextResponse(buffer, {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': 'inline; filename="vista-previa-plantilla.pdf"',
        ...(aviso ? { 'X-Report-Template-Warning': aviso } : {}),
      },
    });
  } catch (error) {
    return jsonError(toApiError(error));
  }
}
