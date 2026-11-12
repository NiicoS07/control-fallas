import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { etiquetaEstado } from '@/lib/estados/presentacion';
import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import { ApiError, jsonError, toApiError } from '@/lib/api/rest';
import { authenticateRequest } from '@/lib/auth/session';
import {
  anchosXlsx,
  encabezados,
  filasParaCsv,
  filasParaXlsx,
  type ExportColumn,
  type HistorialEquipoExport,
} from '@/lib/export/columns';
import {
  buildCsv,
  CONTENT_TYPE_POR_FORMATO,
  contentDispositionAdjunto,
  nombreArchivoExport,
  resolveFormatoExport,
  type FormatoExport,
} from '@/lib/export/csv';
import { filtroRangoFechas, formatearFechaHora } from '@/lib/fechas';
import { DEFAULT_BRANDING } from '@/lib/branding/defaults';
import { elegirAssetLogoPdf, resolverLogoParaPdf } from '@/lib/reportTemplates/logoPdf';
import { generarPdfConPlantilla } from '@/lib/reportTemplates/pdfPlantilla';
import { columnasEfectivasHistorialEquipos } from '@/lib/reportTemplates/servicio';
import { hojaXlsxConPlantilla, type EncabezadoHojaPlantilla } from '@/lib/reportTemplates/xlsxPlantilla';

const corsHeaders = {
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

export async function OPTIONS() {
  return NextResponse.json({}, { headers: corsHeaders });
}

function cabecerasDescarga(formato: FormatoExport, tenantSlug: string | null) {
  return {
    ...corsHeaders,
    'Content-Type': CONTENT_TYPE_POR_FORMATO[formato],
    'Content-Disposition': contentDispositionAdjunto(
      nombreArchivoExport('historial-equipos', tenantSlug, formato),
    ),
  };
}

// GET /api/reportes/equipos/export - Exportar historial de equipos a CSV, Excel o PDF (RF047)
export async function GET(req: NextRequest) {
  try {
    const principal = await authenticateRequest(req);
    if (!principal.tenantId) throw new ApiError(403, 'FORBIDDEN', 'Operacion no autorizada');

    // Obtener parámetros de query
    const { searchParams } = new URL(req.url);
    const equipoId = searchParams.get('equipoId'); // Filtrar por equipo (opcional)
    const accion = searchParams.get('accion'); // Filtrar por acción (opcional)
    const fechaInicio = searchParams.get('fechaInicio'); // Fecha inicio (opcional)
    const fechaFin = searchParams.get('fechaFin'); // Fecha fin (opcional)
    const laboratorioId = searchParams.get('laboratorioId'); // Filtrar por laboratorio (opcional)

    // csv | xlsx | pdf; sin el parámetro se mantiene el comportamiento anterior
    const formato = resolveFormatoExport(searchParams);
    if (!formato) throw new ApiError(400, 'BAD_REQUEST', 'Formato no valido');

    // Construir filtros
    const where: any = { tenantId: principal.tenantId,
      ...(principal.kind === 'DESKTOP_CREDENTIAL' ? { equipo: { laboratorio: { is: { credencialDocente: { is: { id: principal.id } } } } } } : {}) };

    if (equipoId) {
      where.equipoId = parseInt(equipoId);
    }

    if (accion) {
      where.accion = accion;
    }

    // Días chilenos, igual que el export de tickets: una fecha sola es el día
    // local completo y una fecha con hora se respeta tal cual.
    const rango = filtroRangoFechas(fechaInicio, fechaFin);
    if (rango) {
      where.fecha = rango;
    }

    // Obtener historial de equipos
    let historial = await prisma.historialEquipo.findMany({
      where,
      include: {
        equipo: {
          include: {
            tipo: true,
            marca: true,
            modelo: true,
            laboratorio: true,
            aula: true,
          },
        },
      },
      orderBy: { fecha: 'desc' },
    });

    // Filtrar por laboratorioId si se especificó
    if (laboratorioId) {
      historial = historial.filter(h =>
        h.equipo?.laboratorioId === parseInt(laboratorioId)
      );
    }

    // El nombre del archivo lleva la institución, así que un export de un
    // tenant no se confunde con el de otro en la carpeta de descargas. De
    // paso trae la plantilla del tenant (RF045) y el branding que necesita
    // el PDF cuando hay plantilla.
    const tenant = await prisma.tenant.findUnique({
      where: { id: principal.tenantId },
      select: {
        slug: true,
        branding: {
          select: {
            primaryColor: true,
            logoAsset: { select: { bytes: true, mimeType: true } },
            logoPngAsset: { select: { bytes: true, mimeType: true } },
          },
        },
        reportTemplates: { where: { tipo: 'HISTORIAL_EQUIPOS' }, take: 1 },
      },
    });
    const cabeceras = cabecerasDescarga(formato, tenant?.slug ?? null);
    const plantilla = tenant?.reportTemplates?.[0] ?? null;
    const columnas = columnasEfectivasHistorialEquipos(plantilla);

    if (formato === 'csv') {
      return generateCSV(historial, cabeceras, columnas);
    }
    if (formato === 'xlsx') {
      return generateExcel(historial, cabeceras, columnas, plantilla);
    }
    // Sin plantilla, el PDF sigue siendo exactamente el de antes.
    if (!plantilla) return generatePDF(historial, cabeceras);

    const { logo, aviso } = resolverLogoParaPdf(plantilla.mostrarLogo ? elegirAssetLogoPdf(tenant?.branding) : null);
    if (aviso) console.warn(`[reportes/equipos/export] ${aviso}`);
    const buffer = generarPdfConPlantilla({
      titulo: plantilla.titulo,
      encabezadoTexto: plantilla.encabezadoTexto,
      pieTexto: plantilla.pieTexto,
      orientacion: plantilla.orientacion,
      columnas,
      filas: historial,
      totalLabel: `Total de registros: ${historial.length}`,
      colorPrimario: tenant?.branding?.primaryColor ?? DEFAULT_BRANDING.primaryColor,
      logo,
    });
    return new NextResponse(buffer, { headers: cabeceras });
  } catch (error) {
    return jsonError(toApiError(error));
  }
}

function generateCSV(historial: any[], headers: Record<string, string>, columnas: readonly ExportColumn<HistorialEquipoExport>[]) {
  const csv = buildCsv(
    encabezados(columnas),
    filasParaCsv(columnas, historial),
  );

  return new NextResponse(csv, { headers });
}

function generateExcel(
  historial: any[],
  headers: Record<string, string>,
  columnas: readonly ExportColumn<HistorialEquipoExport>[],
  plantilla: EncabezadoHojaPlantilla | null,
) {
  // Sin plantilla: igual que antes, solo la tabla. Con plantilla: título y
  // encabezado arriba de la tabla (RF045), que sigue siendo filtrable.
  const ws = plantilla
    ? hojaXlsxConPlantilla(columnas, historial, plantilla)
    : XLSX.utils.json_to_sheet(filasParaXlsx(columnas, historial), { header: encabezados(columnas) });
  if (!plantilla) ws['!cols'] = anchosXlsx(columnas);

  // Crear workbook
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Historial Equipos');

  // Generar buffer
  const buffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });

  // Retornar como archivo descargable
  return new NextResponse(buffer, { headers });
}

function generatePDF(historial: any[], headers: Record<string, string>) {
  const doc = new jsPDF();
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 15;
  let y = margin;

  // Título
  doc.setFontSize(18);
  doc.setFont('helvetica', 'bold');
  doc.text('Historial de Equipos', pageWidth / 2, y, { align: 'center' });
  y += 10;

  doc.setFontSize(10);
  doc.setFont('helvetica', 'normal');
  doc.text(`Generado: ${formatearFechaHora(new Date())}`, pageWidth / 2, y, { align: 'center' });
  y += 10;

  doc.setFontSize(9);
  doc.text(`Total de registros: ${historial.length}`, pageWidth / 2, y, { align: 'center' });
  y += 10;

  // Entradas de historial
  historial.forEach((entry, index) => {
    const equipo = entry.equipo;

    // Verificar si necesitamos nueva página
    if (y > pageHeight - 50) {
      doc.addPage();
      y = margin;
    }

    // Header de entrada
    doc.setFillColor(239, 68, 68); // bg-red-500
    doc.rect(margin, y, pageWidth - 2 * margin, 7, 'F');

    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.text(`${formatearFechaHora(entry.fecha)} - ${entry.accion}`, margin + 2, y + 5);

    y += 9;
    doc.setTextColor(0, 0, 0);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);

    // Equipo
    if (equipo) {
      const equipoText = `${equipo.tipo?.nombre || 'N/A'} - ${equipo.marca?.nombre || ''} ${equipo.modelo?.nombre || ''} (${equipo.codigoQR || 'Sin código'})`;
      doc.setFont('helvetica', 'bold');
      doc.text('Equipo:', margin, y);
      doc.setFont('helvetica', 'normal');
      const equipoLines = doc.splitTextToSize(equipoText, pageWidth - 2 * margin - 20);
      doc.text(equipoLines, margin + 20, y);
      y += equipoLines.length * 4;
    }

    // Ubicación
    const ubicacion = equipo?.laboratorio?.nombre || equipo?.aula?.nombre || 'Sin ubicación';
    doc.setFont('helvetica', 'bold');
    doc.text('Ubicación:', margin, y);
    doc.setFont('helvetica', 'normal');
    doc.text(ubicacion, margin + 25, y);
    y += 4;

    // Detalle
    if (entry.detalle) {
      doc.setFont('helvetica', 'bold');
      doc.text('Detalle:', margin, y);
      doc.setFont('helvetica', 'normal');
      const detalleLines = doc.splitTextToSize(entry.detalle, pageWidth - 2 * margin - 20);
      doc.text(detalleLines, margin + 20, y);
      y += detalleLines.length * 4;
    }

    // Responsable
    if (entry.responsable) {
      doc.setFont('helvetica', 'bold');
      doc.text('Responsable:', margin, y);
      doc.setFont('helvetica', 'normal');
      doc.text(entry.responsable, margin + 28, y);
      y += 4;
    }

    // Cambios de estado
    if (entry.estadoTecnicoAnterior && entry.estadoTecnicoNuevo) {
      doc.setFont('helvetica', 'bold');
      doc.text('Estado Técnico:', margin, y);
      doc.setFont('helvetica', 'normal');
      doc.text(`${etiquetaEstado(entry.estadoTecnicoAnterior)} → ${etiquetaEstado(entry.estadoTecnicoNuevo)}`, margin + 30, y);
      y += 4;
    }

    if (entry.estadoOperativoAnterior && entry.estadoOperativoNuevo) {
      doc.setFont('helvetica', 'bold');
      doc.text('Estado Operativo:', margin, y);
      doc.setFont('helvetica', 'normal');
      doc.text(`${etiquetaEstado(entry.estadoOperativoAnterior)} → ${etiquetaEstado(entry.estadoOperativoNuevo)}`, margin + 35, y);
      y += 4;
    }

    y += 3;

    // Línea separadora
    doc.setDrawColor(200, 200, 200);
    doc.line(margin, y, pageWidth - margin, y);
    y += 4;
  });

  // Generar buffer
  const buffer = Buffer.from(doc.output('arraybuffer'));

  // Retornar como archivo descargable
  return new NextResponse(buffer, { headers });
}
