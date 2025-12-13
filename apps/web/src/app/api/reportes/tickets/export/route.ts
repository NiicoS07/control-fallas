import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { decode, getToken } from 'next-auth/jwt';
import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

export async function OPTIONS() {
  return NextResponse.json({}, { headers: corsHeaders });
}

// GET /api/reportes/tickets/export - Exportar historial de tickets a Excel o PDF (RF038)
export async function GET(req: NextRequest) {
  try {
    // Verificar token JWT (vía header Bearer o cookie de NextAuth)
    const authHeader = req.headers.get('authorization');
    const bearerToken = authHeader?.startsWith('Bearer ') ? authHeader.substring(7) : null;

    const decoded = bearerToken
      ? await decode({ token: bearerToken, secret: process.env.NEXTAUTH_SECRET! })
      : await getToken({ req, secret: process.env.NEXTAUTH_SECRET });

    if (!decoded) {
      return NextResponse.json(
        { error: 'Token inválido o expirado' },
        { status: 401, headers: corsHeaders }
      );
    }

    // Obtener parámetros de query
    const { searchParams } = new URL(req.url);
    const formato = searchParams.get('formato') || 'excel'; // excel | pdf
    const estado = searchParams.get('estado'); // Filtrar por estado (opcional)
    const fechaInicio = searchParams.get('fechaInicio'); // Fecha inicio (opcional)
    const fechaFin = searchParams.get('fechaFin'); // Fecha fin (opcional)
    const laboratorioId = searchParams.get('laboratorioId'); // Filtrar por laboratorio (opcional)
    const preview = searchParams.get('preview') === 'true';

    // Construir filtros
    const where: any = {};

    if (estado) {
      where.estado = estado;
    }

    if (fechaInicio || fechaFin) {
      where.createdAt = {};
      if (fechaInicio) {
        const startDate = new Date(fechaInicio);
        // cubrir todo el día de inicio
        startDate.setUTCHours(0, 0, 0, 0);
        where.createdAt.gte = startDate;
      }
      if (fechaFin) {
        const endDate = new Date(fechaFin);
        // cubrir todo el día de fin
        endDate.setUTCHours(23, 59, 59, 999);
        where.createdAt.lte = endDate;
      }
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
          orderBy: { createdAt: 'asc' },
        },
      },
      orderBy: { createdAt: 'asc' }, // ordenar de más antiguos a más recientes
    });

    // Filtrar tickets por laboratorioId si se especificó
    const ticketsFiltrados = laboratorioId
      ? tickets.filter(ticket =>
          ticket.itemsEquipo.some(item =>
            item.equipo?.laboratorioId === parseInt(laboratorioId)
          )
        )
      : tickets;

    if (preview) {
      return NextResponse.json({ total: ticketsFiltrados.length }, { headers: corsHeaders });
    }

    if (formato === 'excel') {
      // Generar Excel
      return generateExcel(ticketsFiltrados);
    } else if (formato === 'pdf') {
      // Generar PDF
      return generatePDF(ticketsFiltrados);
    } else {
      return NextResponse.json(
        { error: 'Formato no válido. Use "excel" o "pdf"' },
        { status: 400, headers: corsHeaders }
      );
    }
  } catch (error) {
    console.error('Error al exportar tickets:', error);
    return NextResponse.json(
      { error: 'Error al exportar tickets' },
      { status: 500, headers: corsHeaders }
    );
  }
}

function generateExcel(tickets: any[]) {
  // Preparar datos para Excel
  const data = tickets.map((ticket) => {
    const equipos = ticket.itemsEquipo
      .map((item: any) => {
        const equipo = item.equipo;
        if (!equipo) return 'Equipo no disponible';
        return `${equipo.tipo?.nombre || 'N/A'} - ${equipo.marca?.nombre || ''} ${equipo.modelo?.nombre || ''} (${equipo.codigoQR || 'Sin código'})`;
      })
      .join('; ');

    const ubicacion = ticket.itemsEquipo[0]?.equipo?.laboratorio?.nombre ||
                     ticket.itemsEquipo[0]?.equipo?.aula?.nombre ||
                     'Sin ubicación';

    return {
      'ID Ticket': ticket.id,
      'Título': ticket.titulo,
      'Estado': ticket.estado,
      'Descripción': ticket.descripcion || 'Sin descripción',
      'Equipos Afectados': equipos,
      'Ubicación': ubicacion,
      'Asignado a': ticket.asignadoANombre || 'Sin asignar',
      'Fecha Reporte': new Date(ticket.createdAt).toLocaleString('es-CL'),
      'Fecha Actualización': ticket.updatedAt ? new Date(ticket.updatedAt).toLocaleString('es-CL') : 'N/A',
      'Fecha Cierre': ticket.fechaCierre ? new Date(ticket.fechaCierre).toLocaleString('es-CL') : 'N/A',
      'Total Comentarios': ticket.comentarios?.length || 0,
    };
  });

  // Crear workbook
  const ws = XLSX.utils.json_to_sheet(data);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Tickets');

  // Ajustar ancho de columnas
  const colWidths = [
    { wch: 10 }, // ID
    { wch: 30 }, // Título
    { wch: 15 }, // Estado
    { wch: 40 }, // Descripción
    { wch: 50 }, // Equipos
    { wch: 20 }, // Ubicación
    { wch: 20 }, // Asignado a
    { wch: 18 }, // Fecha Reporte
    { wch: 18 }, // Fecha Actualización
    { wch: 18 }, // Fecha Cierre
    { wch: 12 }, // Comentarios
  ];
  ws['!cols'] = colWidths;

  // Generar buffer
  const buffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });

  // Retornar como archivo descargable
  return new NextResponse(buffer, {
    headers: {
      ...corsHeaders,
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="reporte-tickets-${new Date().toISOString().split('T')[0]}.xlsx"`,
    },
  });
}

function generatePDF(tickets: any[]) {
  const doc = new jsPDF();
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 15;
  let y = margin;

  // Color principal (navbar): Tailwind red-700 => rgb(185, 28, 28)
  const primaryRed = { r: 185, g: 28, b: 28 };

  // Título
  doc.setFontSize(18);
  doc.setFont('helvetica', 'bold');
  doc.text('Reporte de Tickets', pageWidth / 2, y, { align: 'center' });
  y += 12;

  doc.setFontSize(10);
  doc.setFont('helvetica', 'normal');
  doc.text(`Generado: ${new Date().toLocaleString('es-CL')}`, pageWidth / 2, y, { align: 'center' });
  y += 12;

  doc.setFontSize(9);
  doc.text(`Total de tickets: ${tickets.length}`, pageWidth / 2, y, { align: 'center' });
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
    doc.rect(margin, y, pageWidth - 2 * margin, 8, 'F');

    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.text(`Ticket #${ticket.id} - ${ticket.titulo}`, margin + 2, y + 5);

    y += 14; // más espacio entre el header rojo y el contenido
    doc.setTextColor(0, 0, 0);
    doc.setFont('helvetica', 'normal');

    // Estado
    doc.setFont('helvetica', 'bold');
    doc.text('Estado:', margin, y);
    doc.setFont('helvetica', 'normal');
    doc.text(ticket.estado, margin + 20, y);
    y += 5;

    // Descripción
    if (ticket.descripcion) {
      doc.setFont('helvetica', 'bold');
      doc.text('Descripción:', margin, y);
      doc.setFont('helvetica', 'normal');
      const descripcionLines = doc.splitTextToSize(ticket.descripcion, pageWidth - 2 * margin - 30);
      doc.text(descripcionLines, margin + 30, y);
      y += descripcionLines.length * 5;
      y += 2; // pequeño espacio extra tras descripción
    }

    // Equipos
    doc.setFont('helvetica', 'bold');
    doc.text('Equipos:', margin, y);
    doc.setFont('helvetica', 'normal');

    ticket.itemsEquipo.forEach((item: any, idx: number) => {
      const equipo = item.equipo;
      if (!equipo) return;

      const equipoText = `${idx + 1}. ${equipo.tipo?.nombre || 'N/A'} - ${equipo.marca?.nombre || ''} ${equipo.modelo?.nombre || ''} (${equipo.codigoQR || 'Sin código'})`;
      const equipoLines = doc.splitTextToSize(equipoText, pageWidth - 2 * margin - 20);
      doc.text(equipoLines, margin + 20, y);
      y += equipoLines.length * 5;
      y += 1; // espacio entre equipos
    });

    // Fechas
    doc.setFont('helvetica', 'bold');
    doc.text('Reportado:', margin, y);
    doc.setFont('helvetica', 'normal');
    doc.text(new Date(ticket.createdAt).toLocaleString('es-CL'), margin + 25, y);

    if (ticket.fechaCierre) {
      doc.setFont('helvetica', 'bold');
      doc.text('Cerrado:', margin + 80, y);
      doc.setFont('helvetica', 'normal');
      doc.text(new Date(ticket.fechaCierre).toLocaleString('es-CL'), margin + 100, y);
    }

    y += 8;

    // Línea separadora
    doc.setDrawColor(200, 200, 200);
    doc.line(margin, y, pageWidth - margin, y);
    y += 5;
  });

  // Generar buffer
  const buffer = Buffer.from(doc.output('arraybuffer'));

  // Retornar como archivo descargable
  return new NextResponse(buffer, {
    headers: {
      ...corsHeaders,
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="reporte-tickets-${new Date().toISOString().split('T')[0]}.pdf"`,
    },
  });
}
