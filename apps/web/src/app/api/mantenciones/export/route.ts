import { NextRequest, NextResponse } from "next/server";
import * as XLSX from "xlsx";
import jsPDF from "jspdf";
import { prisma } from "@/lib/prisma";
import { ApiError, jsonError, toApiError } from "@/lib/api/rest";
import { registroSelect, registroWhere } from "@/lib/api/maintenance-command";
import { requireTenant, authorize } from "@/lib/auth/authorize";
import { authenticateRequest } from "@/lib/auth/session";
import {
  buildCsv,
  contentDispositionAdjunto,
  resolveFormatoExport,
  CONTENT_TYPE_POR_FORMATO,
} from "@/lib/export/csv";
import { claseLabel, formatFechaHora } from "@/lib/mantenciones";

const COLUMNAS = [
  {
    header: "Período",
    value: (row: FilaExport) =>
      new Intl.DateTimeFormat("es-CL", {
        month: "long",
        year: "numeric",
        timeZone: "America/Santiago",
      }).format(row.fechaRealizacion),
  },
  {
    header: "Fecha",
    value: (row: FilaExport) => formatFechaHora(row.fechaRealizacion),
  },
  { header: "Categoría", value: (row: FilaExport) => row.categoria.nombre },
  { header: "Laboratorio", value: (row: FilaExport) => row.laboratorio.nombre },
  { header: "Trabajo", value: (row: FilaExport) => claseLabel(row.clase) },
  { header: "Avance", value: () => "Completado" },
  { header: "Soporte asignado", value: (row: FilaExport) => row.autorNombre },
  { header: "Estado", value: () => "Registrada" },
  {
    header: "Equipo",
    value: (row: FilaExport) => row.equipo?.descripcion ?? "Sala completa",
  },
  { header: "Descripción", value: (row: FilaExport) => row.descripcion },
  { header: "Ticket asociado", value: (row: FilaExport) => row.ticketId ?? "" },
] as const;

type FilaExport = Awaited<
  ReturnType<
    typeof prisma.registroMantencion.findMany<{
      select: typeof registroSelect;
    }>
  >
>[number];

export async function GET(req: NextRequest) {
  try {
    const principal = await authenticateRequest(req);
    const tenantId = requireTenant(principal);
    authorize(principal, "SUPPORT_OR_ADMIN", { tenantId });
    const search = new URL(req.url).searchParams;
    const formato = resolveFormatoExport(search);
    if (!formato) throw new ApiError(400, "BAD_REQUEST", "Formato no válido");
    const filtros = new URLSearchParams(search);
    filtros.delete("format");
    const where = registroWhere(tenantId, filtros);
    const registros = await prisma.registroMantencion.findMany({
      where,
      select: registroSelect,
      orderBy: [{ fechaRealizacion: "desc" }, { id: "desc" }],
    });
    const filas = registros as FilaExport[];
    const valores = filas.map((fila) =>
      COLUMNAS.map((columna) => columna.value(fila)),
    );
    const encabezados = COLUMNAS.map((columna) => columna.header);
    const nombre = `reporte-mantenciones-${new Date().toISOString().slice(0, 10)}`;
    const headers = {
      "Content-Type": CONTENT_TYPE_POR_FORMATO[formato],
      "Content-Disposition": contentDispositionAdjunto(`${nombre}.${formato}`),
    };

    if (formato === "csv") {
      return new NextResponse(buildCsv(encabezados, valores), { headers });
    }
    if (formato === "xlsx") {
      const sheet = XLSX.utils.aoa_to_sheet([encabezados, ...valores]);
      const book = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(book, sheet, "Mantenciones");
      const bytes = XLSX.write(book, { type: "buffer", bookType: "xlsx" });
      return new NextResponse(bytes, { headers });
    }

    const pdf = new jsPDF({ orientation: "landscape" });
    pdf.setFontSize(16);
    pdf.text("Reporte de mantenciones", 14, 16);
    pdf.setFontSize(8);
    const anchos = [22, 24, 24, 24, 22, 22, 25, 20, 28, 50, 18];
    const alto = 7;
    const dibujarFila = (celdas: string[], y: number) => {
      let x = 14;
      celdas.forEach((celda, indice) => {
        const texto = pdf.splitTextToSize(
          String(celda),
          anchos[indice] - 2,
        ) as string[];
        pdf.text(texto[0] ?? "", x, y);
        x += anchos[indice];
      });
    };
    let y = 25;
    dibujarFila(encabezados, y);
    y += alto;
    filas.forEach((fila, indice) => {
      if (y > 190) {
        pdf.addPage("a4", "landscape");
        dibujarFila(encabezados, 15);
        y = 22;
      }
      dibujarFila(valores[indice].map(String), y);
      y += alto;
    });
    return new NextResponse(pdf.output("arraybuffer"), { headers });
  } catch (error) {
    return jsonError(toApiError(error));
  }
}
