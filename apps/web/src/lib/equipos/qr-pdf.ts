import { jsPDF } from "jspdf";
import QRCode from "qrcode";
import { derivarUbicacionEquipo } from "@/lib/miniplano";
import { calcularGeometria, type EquipoQr, type GrupoQr, type LaboratorioQr, type OpcionesQr } from "./qr-hoja";

export async function generarPdfQr(grupos: GrupoQr[], laboratorios: LaboratorioQr[], opciones: OpcionesQr, logoDataUrl?: string): Promise<Uint8Array> {
  const pdf = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const geometry = calcularGeometria(opciones.tamano);
  const pages = grupos.flatMap((group) => Array.from({ length: Math.ceil(group.equipos.length / geometry.porHoja) }, (_, index) => ({ group, index })));
  if (!pages.length) pages.push({ group: { nombre: "Sin equipos", tipo: "sin", equipos: [] }, index: 0 });
  for (let pageIndex = 0; pageIndex < pages.length; pageIndex += 1) {
    if (pageIndex > 0) pdf.addPage();
    const { group, index } = pages[pageIndex];
    drawHeader(pdf, group.nombre, group.equipos.length, pageIndex + 1, pages.length,
      laboratorios.find((lab) => lab.nombre === group.nombre)?.piso, logoDataUrl);
    const current = group.equipos.slice(index * geometry.porHoja, (index + 1) * geometry.porHoja);
    for (let itemIndex = 0; itemIndex < current.length; itemIndex += 1) {
      const equipo = current[itemIndex];
      const col = itemIndex % geometry.columnas;
      const row = Math.floor(itemIndex / geometry.columnas);
      const x = geometry.margen + col * (geometry.ancho + geometry.gapX);
      const y = 31 + row * (geometry.alto + geometry.gapY);
      await drawLabel(pdf, equipo, x, y, geometry.ancho, geometry.alto, opciones, laboratorios);
    }
    drawFooter(pdf);
  }
  return new Uint8Array(pdf.output("arraybuffer"));
}

function drawHeader(pdf: jsPDF, title: string, count: number, page: number, total: number, floor?: string | null, logoDataUrl?: string): void {
  pdf.setDrawColor(37, 99, 235); pdf.setLineWidth(1.2); pdf.line(10, 10, 200, 10);
  pdf.setFont("helvetica", "bold"); pdf.setFontSize(14); pdf.text(title, 10, 17, { maxWidth: 150 });
  pdf.setFont("helvetica", "normal"); pdf.setFontSize(8); pdf.text(`${count} equipos impresos`, 10, 23);
  if (floor) pdf.text(floor, 10, 27);
  if (logoDataUrl) pdf.addImage(logoDataUrl, "PNG", 177, 11, 20, 12);
  pdf.text(`Hoja ${page} de ${total}`, 200, 17, { align: "right" });
}

async function drawLabel(pdf: jsPDF, equipo: EquipoQr, x: number, y: number, width: number, height: number,
  opciones: OpcionesQr, laboratorios: LaboratorioQr[]): Promise<void> {
  const small = opciones.tamano === "pequena";
  const lab = laboratorios.find((item) => item.id === equipo.laboratorioId);
  const position = lab ? derivarUbicacionEquipo(lab.layoutJson, equipo.id) : null;
  pdf.setDrawColor(140); pdf.setLineDashPattern([1, 1], 0); pdf.rect(x, y, width, height); pdf.setLineDashPattern([], 0);
  pdf.setFont("helvetica", "bold"); pdf.setFontSize(small ? 8 : 11);
  pdf.text(position ? `F${position.fila}${small ? "·" : " · "}P${position.posicion}` : "Sin posición", x + width / 2, y + 7, { align: "center" });
  if (!small && position) {
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(6);
    pdf.text(`Fila ${position.fila} · Puesto ${position.posicion}`, x + width / 2, y + 11, { align: "center" });
  }
  if (equipo.codigoQR) {
    const qr = await QRCode.toDataURL(equipo.codigoQR, { width: 350, margin: 1 });
    const size = Math.min(width - 8, height - (small ? 24 : 32));
    pdf.addImage(qr, "PNG", x + (width - size) / 2, y + (small ? 11 : 14), size, size);
  }
  pdf.setFont("helvetica", "bold"); pdf.setFontSize(small ? 7 : 9);
  pdf.text(equipo.codigoQR ?? "", x + width / 2, y + height - 10, { align: "center", maxWidth: width - 4 });
  pdf.setFont("helvetica", "normal"); pdf.setFontSize(6);
  const location = lab?.nombre ?? equipo.aula?.nombre;
  pdf.text(`Tipo · ${equipo.tipo.nombre}${location ? ` · ${location}` : ""}`, x + width / 2, y + height - 5, { align: "center", maxWidth: width - 4 });
}

function drawFooter(pdf: jsPDF): void {
  const date = new Intl.DateTimeFormat("es-CL", { timeZone: "America/Santiago", dateStyle: "long" }).format(new Date());
  pdf.setFont("helvetica", "normal"); pdf.setFontSize(7); pdf.setTextColor(90);
  pdf.text("Ordenado por fila y puesto", 10, 290); pdf.text("Control de Fallas", 105, 290, { align: "center" });
  pdf.text(date, 200, 290, { align: "right" });
}
