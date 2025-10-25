import { NextRequest, NextResponse } from "next/server";
import { PrismaClient } from "@prisma/client";
import QRCode from "qrcode";
import { jsPDF } from "jspdf";

const prisma = new PrismaClient();

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { equipoIds } = body;

    if (!Array.isArray(equipoIds) || equipoIds.length === 0) {
      return NextResponse.json(
        { error: "Se requiere un array de IDs de equipos" },
        { status: 400 }
      );
    }

    // Obtener los equipos de la base de datos
    const equipos = await prisma.equipo.findMany({
      where: {
        id: { in: equipoIds },
        codigoQR: { not: null },
      },
      include: {
        tipo: true,
        marca: true,
        modelo: true,
      },
    });

    if (equipos.length === 0) {
      return NextResponse.json(
        { error: "No se encontraron equipos con los IDs proporcionados" },
        { status: 404 }
      );
    }

    // Crear el PDF
    const pdf = new jsPDF({
      orientation: "portrait",
      unit: "mm",
      format: "a4",
    });

    const pageWidth = pdf.internal.pageSize.getWidth();
    const pageHeight = pdf.internal.pageSize.getHeight();
    const margin = 15;
    const qrSize = 60; // Tamaño del QR en mm
    const qrPerRow = 2; // 2 QRs por fila
    const spacing = 10; // Espaciado entre QRs

    let currentX = margin;
    let currentY = margin;
    let count = 0;

    for (const equipo of equipos) {
      if (!equipo.codigoQR) continue;

      // Generar el QR code como data URL
      const qrDataURL = await QRCode.toDataURL(equipo.codigoQR, {
        width: 500,
        margin: 1,
      });

      // Si no cabe en la página actual, crear una nueva
      if (currentY + qrSize + 30 > pageHeight - margin) {
        pdf.addPage();
        currentX = margin;
        currentY = margin;
        count = 0;
      }

      // Dibujar el QR code
      pdf.addImage(qrDataURL, "PNG", currentX, currentY, qrSize, qrSize);

      // Agregar información del equipo
      pdf.setFontSize(10);
      pdf.setFont("helvetica", "bold");
      pdf.text(equipo.codigoQR, currentX + qrSize / 2, currentY + qrSize + 5, {
        align: "center",
      });

      pdf.setFontSize(8);
      pdf.setFont("helvetica", "normal");
      const tipoText = `Tipo: ${equipo.tipo.nombre}`;
      pdf.text(tipoText, currentX + qrSize / 2, currentY + qrSize + 10, {
        align: "center",
      });

      if (equipo.marca) {
        const marcaText = `${equipo.marca.nombre}${
          equipo.modelo ? ` - ${equipo.modelo.nombre}` : ""
        }`;
        pdf.text(marcaText, currentX + qrSize / 2, currentY + qrSize + 15, {
          align: "center",
        });
      }

      // Calcular posición del siguiente QR
      count++;
      if (count % qrPerRow === 0) {
        // Nueva fila
        currentX = margin;
        currentY += qrSize + 30; // 30mm para info + espaciado
      } else {
        // Siguiente columna
        currentX += qrSize + spacing;
      }
    }

    // Marcar los equipos como impresos
    await prisma.equipo.updateMany({
      where: {
        id: { in: equipoIds },
      },
      data: {
        qrImpreso: true,
        qrImpresoFecha: new Date(),
      },
    });

    // Generar el PDF como buffer
    const pdfBuffer = Buffer.from(pdf.output("arraybuffer"));

    // Retornar el PDF
    return new NextResponse(pdfBuffer, {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="equipos-qr-${Date.now()}.pdf"`,
      },
    });
  } catch (error) {
    console.error("Error generando PDF:", error);
    return NextResponse.json(
      { error: "Error al generar el PDF" },
      { status: 500 }
    );
  }
}
