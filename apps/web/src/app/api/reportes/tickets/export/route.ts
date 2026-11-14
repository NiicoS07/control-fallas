import { NextRequest, NextResponse } from "next/server";
import { EstadoTicket, type Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import * as XLSX from "xlsx";
import jsPDF from "jspdf";
import { ApiError, jsonError, jsonSuccess, toApiError } from "@/lib/api/rest";
import { authenticateRequest } from "@/lib/auth/session";
import {
  anchosXlsx,
  encabezados,
  filasParaCsv,
  filasParaXlsx,
  type ExportColumn,
  type TicketExport,
} from "@/lib/export/columns";
import {
  buildCsv,
  CONTENT_TYPE_POR_FORMATO,
  contentDispositionAdjunto,
  nombreArchivoExport,
  resolveFormatoExport,
  type FormatoExport,
} from "@/lib/export/csv";
import { filtroRangoFechas, formatearFechaHora } from "@/lib/fechas";
import { DEFAULT_BRANDING } from "@/lib/branding/defaults";
import {
  elegirAssetLogoPdf,
  resolverLogoParaPdf,
} from "@/lib/reportTemplates/logoPdf";
import { generarPdfConPlantilla } from "@/lib/reportTemplates/pdfPlantilla";
import { columnasEfectivasTickets } from "@/lib/reportTemplates/servicio";
import {
  hojaXlsxConPlantilla,
  type EncabezadoHojaPlantilla,
} from "@/lib/reportTemplates/xlsxPlantilla";

const corsHeaders = {
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
};

export async function OPTIONS() {
  return NextResponse.json({}, { headers: corsHeaders });
}

function cabecerasDescarga(
  formato: FormatoExport,
  tenantSlug: string | null,
  tipo: string | null,
) {
  return {
    ...corsHeaders,
    "Content-Type": CONTENT_TYPE_POR_FORMATO[formato],
    "Content-Disposition": contentDispositionAdjunto(
      nombreArchivoExport(
        tipo === "SOLICITUD"
          ? "reporte-solicitudes"
          : tipo === "FALLA"
            ? "reporte-fallas"
            : "reporte-tickets",
        tenantSlug,
        formato,
      ),
    ),
  };
}

// GET /api/reportes/tickets/export - Exportar historial de tickets a CSV, Excel o PDF (RF047)
export async function GET(req: NextRequest) {
  try {
    const principal = await authenticateRequest(req);
    if (!principal.tenantId)
      throw new ApiError(403, "FORBIDDEN", "Operacion no autorizada");

    // Obtener parámetros de query
    const { searchParams } = new URL(req.url);
    const estado = searchParams.get("estado"); // Filtrar por estado (opcional)
    const fechaInicio = searchParams.get("fechaInicio"); // Fecha inicio (opcional)
    const fechaFin = searchParams.get("fechaFin"); // Fecha fin (opcional)
    const laboratorioId = searchParams.get("laboratorioId"); // Filtrar por laboratorio (opcional)
    const tipo = searchParams.get("tipo");
    const preview = searchParams.get("preview") === "true";

    // csv | xlsx | pdf; sin el parámetro se mantiene el comportamiento anterior
    const formato = resolveFormatoExport(searchParams);
    if (!formato) throw new ApiError(400, "BAD_REQUEST", "Formato no valido");
    if (tipo && tipo !== "FALLA" && tipo !== "SOLICITUD") {
      throw new ApiError(
        400,
        "BAD_REQUEST",
        "El tipo debe ser FALLA o SOLICITUD",
      );
    }

    // Construir filtros
    const where: Prisma.TicketWhereInput = {
      tenantId: principal.tenantId,
      ...(principal.kind === "DESKTOP_CREDENTIAL"
        ? { reportadoPor: principal.id }
        : {}),
    };

    if (tipo === "FALLA") {
      where.tipo = { in: ["FALLA", "MANTENCION"] };
      where.mantencionProgramada = false;
    } else if (tipo === "SOLICITUD") {
      where.tipo = "SOLICITUD";
    }

    if (estado) {
      where.estado = estado as EstadoTicket;
    }

    // Los días son chilenos, no UTC: `fechaInicio=fechaFin=2026-10-10` trae
    // exactamente lo del 10 de octubre en hora de Chile. Si el parámetro trae
    // hora, se respeta.
    const rango = filtroRangoFechas(fechaInicio, fechaFin);
    if (rango) {
      where.createdAt = rango;
    }

    // Obtener tickets con toda la información necesaria
    const tickets = await prisma.ticket.findMany({
      where,
      include: {
        itemsEquipo: {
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
        },
        comentarios: {
          orderBy: { createdAt: "asc" },
        },
      },
      orderBy: { createdAt: "asc" }, // ordenar de más antiguos a más recientes
    });

    // Filtrar tickets por laboratorioId si se especificó
    const ticketsFiltrados = laboratorioId
      ? tickets.filter((ticket) =>
          ticket.itemsEquipo.some(
            (item) => item.equipo?.laboratorioId === parseInt(laboratorioId),
          ),
        )
      : tickets;

    if (preview) {
      return jsonSuccess({ total: ticketsFiltrados.length });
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
        reportTemplates: { where: { tipo: "TICKETS" }, take: 1 },
      },
    });
    const cabeceras = cabecerasDescarga(formato, tenant?.slug ?? null, tipo);
    const plantilla = tenant?.reportTemplates?.[0] ?? null;
    const columnas = columnasEfectivasTickets(
      plantilla,
      tipo === "FALLA" || tipo === "SOLICITUD" ? tipo : undefined,
    );

    if (formato === "csv") {
      return generateCSV(ticketsFiltrados, cabeceras, columnas);
    }
    if (formato === "xlsx") {
      return generateExcel(ticketsFiltrados, cabeceras, columnas, plantilla);
    }
    // Sin plantilla, el PDF sigue siendo exactamente el de antes (diseño
    // fijo): el criterio de aceptación pide que una institución sin
    // plantilla exporte igual que hoy.
    if (!plantilla) return generatePDF(ticketsFiltrados, cabeceras);

    const { logo, aviso } = resolverLogoParaPdf(
      plantilla.mostrarLogo ? elegirAssetLogoPdf(tenant?.branding) : null,
    );
    if (aviso) console.warn(`[reportes/tickets/export] ${aviso}`);
    const buffer = generarPdfConPlantilla({
      titulo: plantilla.titulo,
      encabezadoTexto: plantilla.encabezadoTexto,
      pieTexto: plantilla.pieTexto,
      orientacion: plantilla.orientacion,
      columnas,
      filas: ticketsFiltrados,
      totalLabel: `Total de tickets: ${ticketsFiltrados.length}`,
      colorPrimario:
        tenant?.branding?.primaryColor ?? DEFAULT_BRANDING.primaryColor,
      logo,
    });
    return new NextResponse(buffer, { headers: cabeceras });
  } catch (error) {
    return jsonError(toApiError(error));
  }
}

function generateCSV(
  tickets: TicketExport[],
  headers: Record<string, string>,
  columnas: readonly ExportColumn<TicketExport>[],
) {
  const csv = buildCsv(encabezados(columnas), filasParaCsv(columnas, tickets));

  return new NextResponse(csv, { headers });
}

function generateExcel(
  tickets: TicketExport[],
  headers: Record<string, string>,
  columnas: readonly ExportColumn<TicketExport>[],
  plantilla: EncabezadoHojaPlantilla | null,
) {
  // Sin plantilla: igual que antes, solo la tabla. Con plantilla: título y
  // encabezado arriba de la tabla (RF045), que sigue siendo filtrable.
  const ws = plantilla
    ? hojaXlsxConPlantilla(columnas, tickets, plantilla)
    : XLSX.utils.json_to_sheet(filasParaXlsx(columnas, tickets), {
        header: encabezados(columnas),
      });
  if (!plantilla) ws["!cols"] = anchosXlsx(columnas);

  // Crear workbook
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Tickets");

  // Generar buffer
  const buffer = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });

  // Retornar como archivo descargable
  return new NextResponse(buffer, { headers });
}

function generatePDF(tickets: TicketExport[], headers: Record<string, string>) {
  const doc = new jsPDF();
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 15;
  let y = margin;

  // Color principal (navbar): Tailwind red-700 => rgb(185, 28, 28)
  const primaryRed = { r: 185, g: 28, b: 28 };

  // Título
  doc.setFontSize(18);
  doc.setFont("helvetica", "bold");
  doc.text("Reporte de Tickets", pageWidth / 2, y, { align: "center" });
  y += 12;

  doc.setFontSize(10);
  doc.setFont("helvetica", "normal");
  doc.text(`Generado: ${formatearFechaHora(new Date())}`, pageWidth / 2, y, {
    align: "center",
  });
  y += 12;

  doc.setFontSize(9);
  doc.text(`Total de tickets: ${tickets.length}`, pageWidth / 2, y, {
    align: "center",
  });
  y += 12;

  // Tickets
  tickets.forEach((ticket, index) => {
    // Verificar si necesitamos nueva página
    if (y > pageHeight - 60) {
      doc.addPage();
      y = margin;
    }

    // Ticket header
    doc.setFillColor(primaryRed.r, primaryRed.g, primaryRed.b);
    doc.rect(margin, y, pageWidth - 2 * margin, 8, "F");

    doc.setTextColor(255, 255, 255);
    doc.setFont("helvetica", "bold");
    doc.text(`Ticket #${ticket.id} - ${ticket.titulo}`, margin + 2, y + 5);

    y += 14; // más espacio entre el header rojo y el contenido
    doc.setTextColor(0, 0, 0);
    doc.setFont("helvetica", "normal");

    // Estado
    doc.setFont("helvetica", "bold");
    doc.text("Estado:", margin, y);
    doc.setFont("helvetica", "normal");
    doc.text(ticket.estado ?? "Desconocido", margin + 20, y);
    y += 5;

    // Descripción
    if (ticket.descripcion) {
      doc.setFont("helvetica", "bold");
      doc.text("Descripción:", margin, y);
      doc.setFont("helvetica", "normal");
      const descripcionLines = doc.splitTextToSize(
        ticket.descripcion,
        pageWidth - 2 * margin - 30,
      );
      doc.text(descripcionLines, margin + 30, y);
      y += descripcionLines.length * 5;
      y += 2; // pequeño espacio extra tras descripción
    }

    // Equipos
    doc.setFont("helvetica", "bold");
    doc.text("Equipos:", margin, y);
    doc.setFont("helvetica", "normal");

    ticket.itemsEquipo?.forEach((item, idx) => {
      const equipo = item.equipo;
      if (!equipo) return;

      const equipoText = [
        `${idx + 1}. ${equipo.tipo?.nombre || "N/A"}`,
        `${equipo.marca?.nombre || ""} ${equipo.modelo?.nombre || ""}`,
        `(${equipo.codigoQR || "Sin código"})`,
      ].join(" - ");
      const equipoLines = doc.splitTextToSize(
        equipoText,
        pageWidth - 2 * margin - 20,
      );
      doc.text(equipoLines, margin + 20, y);
      y += equipoLines.length * 5;
      y += 1; // espacio entre equipos
    });

    // Fechas
    doc.setFont("helvetica", "bold");
    doc.text("Reportado:", margin, y);
    doc.setFont("helvetica", "normal");
    doc.text(
      formatearFechaHora(ticket.createdAt ?? new Date()),
      margin + 25,
      y,
    );

    if (ticket.fechaCierre) {
      doc.setFont("helvetica", "bold");
      doc.text("Cerrado:", margin + 80, y);
      doc.setFont("helvetica", "normal");
      doc.text(formatearFechaHora(ticket.fechaCierre), margin + 100, y);
    }

    y += 8;

    // Línea separadora
    doc.setDrawColor(200, 200, 200);
    doc.line(margin, y, pageWidth - margin, y);
    y += 5;
  });

  // Generar buffer
  const buffer = Buffer.from(doc.output("arraybuffer"));

  // Retornar como archivo descargable
  return new NextResponse(buffer, { headers });
}
