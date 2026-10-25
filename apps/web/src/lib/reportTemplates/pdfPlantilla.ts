/**
 * Render de PDF cuando el tenant tiene una `TenantReportTemplate` (RF045).
 *
 * Sin plantilla, las rutas de export siguen llamando al generador de PDF
 * viejo tal cual estaba (diseño fijo, ver `generatePDF` en cada ruta): ese
 * camino no se toca, para que "una institución sin plantilla exporta
 * exactamente como antes" siga siendo literal. Este módulo es el camino
 * nuevo, que reemplaza las tarjetas de campos fijos (Estado, Descripción,
 * Equipos,...) por la lista de columnas de la plantilla: mismo layout de
 * tarjeta por fila, pero los campos que muestra y su orden los decide
 * `plantilla.columnas`, no el código.
 */

import jsPDF from 'jspdf';
import type { ExportColumn } from '@/lib/export/columns';
import { formatearFechaHora } from '@/lib/fechas';
import type { LogoEmbebiblePdf } from './logoPdf';
import type { OrientacionReportePdf } from './tipos';

function hexARgb(hex: string): { r: number; g: number; b: number } {
  const limpio = hex.replace('#', '');
  const r = parseInt(limpio.slice(0, 2), 16);
  const g = parseInt(limpio.slice(2, 4), 16);
  const b = parseInt(limpio.slice(4, 6), 16);
  return { r: Number.isNaN(r) ? 0 : r, g: Number.isNaN(g) ? 0 : g, b: Number.isNaN(b) ? 0 : b };
}

export type OpcionesPdfPlantilla<T> = {
  titulo: string;
  encabezadoTexto: string | null;
  pieTexto: string | null;
  orientacion: OrientacionReportePdf;
  columnas: readonly ExportColumn<T>[];
  filas: readonly T[];
  totalLabel: string;
  colorPrimario: string;
  logo: LogoEmbebiblePdf | null;
  generadoEn?: Date;
};

export function generarPdfConPlantilla<T>(opciones: OpcionesPdfPlantilla<T>) {
  const doc = new jsPDF({ orientation: opciones.orientacion === 'HORIZONTAL' ? 'landscape' : 'portrait' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 15;
  const primario = hexARgb(opciones.colorPrimario);
  let y = margin;

  // El logo se encaja en una caja de 40 x 18 mm conservando su proporción: un
  // cuadrado fijo aplastaba los logos horizontales (el de INACAP es ~3,7:1).
  const logoAncho = 40;
  const logoAlto = 18;
  // Espacio que se reserva a cada lado del título centrado. Sin logo se
  // mantienen los 18 mm de antes, para no envolver más de la cuenta.
  const reservaLateral = opciones.logo ? logoAncho : 18;
  if (opciones.logo) {
    try {
      const { width, height } = doc.getImageProperties(opciones.logo.bytes);
      const escala = width > 0 && height > 0 ? Math.min(logoAncho / width, logoAlto / height) : 0;
      const ancho = escala ? width * escala : logoAlto;
      const alto = escala ? height * escala : logoAlto;
      doc.addImage(opciones.logo.bytes, opciones.logo.formato, margin, y + (logoAlto - alto) / 2, ancho, alto);
    } catch {
      // Un logo corrupto no debe tumbar el PDF: se sigue sin él.
    }
  }

  // El título, igual que el encabezado, se envuelve: a 18pt bold un título de
  // ~40 caracteres ya ocupa el ancho disponible, y sin envolver salía
  // dibujado fuera de los márgenes (hallazgo 1 de la revisión fría).
  doc.setFontSize(18);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(0, 0, 0);
  const anchoTitulo = pageWidth - 2 * margin - 2 * reservaLateral;
  const lineasTitulo = doc.splitTextToSize(opciones.titulo, anchoTitulo);
  doc.text(lineasTitulo, pageWidth / 2, y + 8, { align: 'center' });
  y += 14 + (lineasTitulo.length - 1) * 7.5;

  if (opciones.encabezadoTexto) {
    doc.setFontSize(10);
    doc.setFont('helvetica', 'normal');
    const lineas = doc.splitTextToSize(opciones.encabezadoTexto, pageWidth - 2 * margin - 2 * reservaLateral);
    doc.text(lineas, pageWidth / 2, y, { align: 'center' });
    y += lineas.length * 5 + 2;
  }

  doc.setFontSize(9);
  doc.setFont('helvetica', 'normal');
  doc.text(`Generado: ${formatearFechaHora(opciones.generadoEn ?? new Date())}`, pageWidth / 2, y, { align: 'center' });
  y += 6;
  doc.text(opciones.totalLabel, pageWidth / 2, y, { align: 'center' });
  y += 10;

  const anchoDisponible = pageWidth - 2 * margin;

  for (const fila of opciones.filas) {
    if (y > pageHeight - 40) {
      doc.addPage();
      y = margin;
    }

    doc.setFillColor(primario.r, primario.g, primario.b);
    doc.rect(margin, y, anchoDisponible, 3, 'F');
    y += 6;

    for (const columna of opciones.columnas) {
      const valor = String(columna.value(fila));
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9);
      doc.setTextColor(primario.r, primario.g, primario.b);
      const etiqueta = `${columna.header}: `;
      doc.text(etiqueta, margin, y);
      const anchoEtiqueta = doc.getTextWidth(etiqueta);

      doc.setFont('helvetica', 'normal');
      doc.setTextColor(0, 0, 0);
      const lineas = doc.splitTextToSize(valor || 'N/A', anchoDisponible - anchoEtiqueta);
      doc.text(lineas, margin + anchoEtiqueta, y);
      y += Math.max(lineas.length, 1) * 4.5;
    }

    y += 3;
    doc.setDrawColor(220, 220, 220);
    doc.line(margin, y, pageWidth - margin, y);
    y += 5;
  }

  // Pie y numeración de página: necesitan saber el total de páginas, que
  // recién se sabe cuando ya se terminó de dibujar todo.
  // El pie se envuelve y se dibuja en su propia línea, encima de "Página X de
  // Y": antes compartían la misma línea de base (el pie centrado, la
  // numeración a la derecha) y un pie largo terminaba solapándola
  // (hallazgo 1 de la revisión fría). La línea de la numeración queda fija;
  // el pie crece hacia arriba según cuántas líneas necesite.
  // El ancho de envoltorio tiene que medirse con la misma fuente/tamaño con
  // que se dibuja (8pt normal): si se mide con lo que haya quedado puesto
  // por la última columna del cuerpo (9pt), el corte de línea no coincide
  // con lo que realmente entra en el ancho disponible.
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  const alturaLineaPie = 3.5;
  const lineasPie = opciones.pieTexto ? doc.splitTextToSize(opciones.pieTexto, pageWidth - 2 * margin) : [];
  const totalPaginas = doc.getNumberOfPages();
  for (let pagina = 1; pagina <= totalPaginas; pagina += 1) {
    doc.setPage(pagina);
    doc.setFontSize(8);
    doc.setTextColor(100, 100, 100);
    if (lineasPie.length > 0) {
      doc.setFont('helvetica', 'normal');
      const baseY = pageHeight - 8 - 6; // 6mm de separación sobre la línea de la numeración
      lineasPie.forEach((linea: string, indice: number) => {
        const yLinea = baseY - (lineasPie.length - 1 - indice) * alturaLineaPie;
        doc.text(linea, pageWidth / 2, yLinea, { align: 'center' });
      });
    }
    doc.text(`Página ${pagina} de ${totalPaginas}`, pageWidth - margin, pageHeight - 8, { align: 'right' });
  }

  return Buffer.from(doc.output('arraybuffer'));
}
