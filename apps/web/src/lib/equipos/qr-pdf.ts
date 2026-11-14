import { jsPDF } from "jspdf";
import QRCode from "qrcode";
import { derivarUbicacionEquipo } from "@/lib/miniplano";
import {
  calcularGeometria,
  colorPrimarioRgb,
  etiquetaOrdenQr,
  type EquipoQr,
  type GrupoQr,
  type LaboratorioQr,
  type OpcionesQr,
} from "./qr-hoja";

export async function generarPdfQr(
  grupos: GrupoQr[],
  laboratorios: LaboratorioQr[],
  opciones: OpcionesQr,
  colorPrimario?: string | null,
  logoDataUrl?: string,
): Promise<Uint8Array> {
  const pdf = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const geometry = calcularGeometria(opciones.tamano);
  const pages = grupos.flatMap((group) => {
    const paginasDelGrupo = Math.ceil(group.equipos.length / geometry.porHoja);
    return Array.from({ length: paginasDelGrupo }, (_, index) => ({ group, index }));
  });
  if (!pages.length) {
    pages.push({ group: { nombre: "Sin equipos", tipo: "sin", equipos: [] }, index: 0 });
  }
  for (let pageIndex = 0; pageIndex < pages.length; pageIndex += 1) {
    if (pageIndex > 0) pdf.addPage();
    const { group, index } = pages[pageIndex];
    dibujarEncabezado(pdf, group, pageIndex + 1, pages.length, colorPrimario, logoDataUrl);
    const current = group.equipos.slice(index * geometry.porHoja, (index + 1) * geometry.porHoja);
    for (let itemIndex = 0; itemIndex < current.length; itemIndex += 1) {
      await dibujarEtiqueta(pdf, current[itemIndex], itemIndex, geometry, opciones, laboratorios);
    }
    dibujarPie(pdf, opciones);
  }
  return new Uint8Array(pdf.output("arraybuffer"));
}

function dibujarEncabezado(
  pdf: jsPDF,
  group: GrupoQr,
  page: number,
  total: number,
  color: string | null | undefined,
  logoDataUrl?: string,
): void {
  const [red, green, blue] = colorPrimarioRgb(color);
  pdf.setDrawColor(red, green, blue);
  pdf.setLineWidth(1.2);
  pdf.line(10, 10, 200, 10);
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(14);
  pdf.text(group.nombre, 10, 17, { maxWidth: 150 });
  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(8);
  pdf.text(`${group.equipos.length} equipos impresos`, 10, 23);
  if (group.piso) pdf.text(group.piso, 10, 27);
  if (logoDataUrl) pdf.addImage(logoDataUrl, "PNG", 177, 11, 20, 12);
  pdf.text(`Hoja ${page} de ${total}`, 200, 17, { align: "right" });
}

async function dibujarEtiqueta(
  pdf: jsPDF,
  equipo: EquipoQr,
  itemIndex: number,
  geometry: ReturnType<typeof calcularGeometria>,
  opciones: OpcionesQr,
  laboratorios: LaboratorioQr[],
): Promise<void> {
  const col = itemIndex % geometry.columnas;
  const row = Math.floor(itemIndex / geometry.columnas);
  const x = geometry.margen + col * (geometry.ancho + geometry.gapX);
  const y = 31 + row * (geometry.alto + geometry.gapY);
  const width = geometry.ancho;
  const height = geometry.alto;
  const small = opciones.tamano === "pequena";
  const lab = laboratorios.find((item) => item.id === equipo.laboratorioId);
  const position = lab ? derivarUbicacionEquipo(lab.layoutJson, equipo.id) : null;
  pdf.setDrawColor(140);
  pdf.setLineDashPattern([1, 1], 0);
  pdf.rect(x, y, width, height);
  pdf.setLineDashPattern([], 0);
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(small ? 8 : 11);
  const positionLabel = position ? `F${position.fila}${small ? "·" : " · "}P${position.posicion}` : "Sin posición";
  pdf.text(positionLabel, x + width / 2, y + 7, { align: "center" });
  if (!small && position) {
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(6);
    const positionLegend = `Fila ${position.fila} · Puesto ${position.posicion}`;
    pdf.text(positionLegend, x + width / 2, y + 11, { align: "center" });
  }
  if (equipo.codigoQR) {
    const qr = await QRCode.toDataURL(equipo.codigoQR, { width: 350, margin: 1 });
    const size = Math.min(width - 8, height - (small ? 24 : 32));
    const qrX = x + (width - size) / 2;
    const qrY = y + (small ? 11 : 14);
    pdf.addImage(qr, "PNG", qrX, qrY, size, size);
  }
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(small ? 7 : 9);
  pdf.text(equipo.codigoQR ?? "", x + width / 2, y + height - 10, { align: "center", maxWidth: width - 4 });
  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(6);
  const location = lab?.nombre ?? equipo.aula?.nombre;
  pdf.text(`Tipo · ${equipo.tipo.nombre}${location ? ` · ${location}` : ""}`, x + width / 2, y + height - 5, { align: "center", maxWidth: width - 4 });
}

function dibujarPie(pdf: jsPDF, opciones: OpcionesQr): void {
  const date = new Intl.DateTimeFormat("es-CL", { timeZone: "America/Santiago", dateStyle: "long" }).format(new Date());
  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(7);
  pdf.setTextColor(90);
  pdf.text(etiquetaOrdenQr(opciones), 10, 290);
  pdf.text("Control de Fallas", 105, 290, { align: "center" });
  pdf.text(date, 200, 290, { align: "right" });
}
