import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { decode } from 'next-auth/jwt';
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

// GET /api/reportes/equipos/export - Exportar historial de equipos a Excel o PDF (RF038)
export async function GET(req: NextRequest) {
  try {
    // Verificar token JWT
    const authHeader = req.headers.get('authorization');
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return NextResponse.json(
        { error: 'Token de autenticación requerido' },
        { status: 401, headers: corsHeaders }
      );
    }

    const token = authHeader.substring(7);
    const decoded = await decode({
      token: token,
      secret: process.env.NEXTAUTH_SECRET!,
    });

    if (!decoded) {
      return NextResponse.json(
        { error: 'Token inválido o expirado' },
        { status: 401, headers: corsHeaders }
      );
    }

    // Obtener parámetros de query
    const { searchParams } = new URL(req.url);
    const formato = searchParams.get('formato') || 'excel'; // excel | pdf
    const equipoId = searchParams.get('equipoId'); // Filtrar por equipo (opcional)
    const accion = searchParams.get('accion'); // Filtrar por acción (opcional)
    const fechaInicio = searchParams.get('fechaInicio'); // Fecha inicio (opcional)
    const fechaFin = searchParams.get('fechaFin'); // Fecha fin (opcional)
    const laboratorioId = searchParams.get('laboratorioId'); // Filtrar por laboratorio (opcional)

    // Construir filtros
    const where: any = {};

    if (equipoId) {
      where.equipoId = parseInt(equipoId);
    }

    if (accion) {
      where.accion = accion;
    }

    if (fechaInicio || fechaFin) {
      where.fecha = {};
      if (fechaInicio) {
        where.fecha.gte = new Date(fechaInicio);
      }
      if (fechaFin) {
        where.fecha.lte = new Date(fechaFin);
      }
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

    if (formato === 'excel') {
      // Generar Excel
      return generateExcel(historial);
    } else if (formato === 'pdf') {
      // Generar PDF
      return generatePDF(historial);
    } else {
      return NextResponse.json(
        { error: 'Formato no válido. Use "excel" o "pdf"' },
        { status: 400, headers: corsHeaders }
      );
    }
  } catch (error) {
    console.error('Error al exportar historial de equipos:', error);
    return NextResponse.json(
      { error: 'Error al exportar historial de equipos' },
      { status: 500, headers: corsHeaders }
    );
  }
}

function generateExcel(historial: any[]) {
  // Preparar datos para Excel
  const data = historial.map((entry) => {
    const equipo = entry.equipo;
    const ubicacion = equipo?.laboratorio?.nombre ||
                     equipo?.aula?.nombre ||
                     'Sin ubicación';

    return {
      'ID Historial': entry.id,
      'Fecha': new Date(entry.fecha).toLocaleString('es-CL'),
      'Acción': entry.accion,
      'Equipo': equipo ? `${equipo.tipo?.nombre || 'N/A'} - ${equipo.marca?.nombre || ''} ${equipo.modelo?.nombre || ''}` : 'Equipo no disponible',
      'Código QR': equipo?.codigoQR || 'Sin código',
      'Ubicación': ubicacion,
      'Detalle': entry.detalle || 'Sin detalle',
      'Responsable': entry.responsable || 'Sin responsable',
      'Estado Operativo Anterior': entry.estadoOperativoAnterior || 'N/A',
      'Estado Operativo Nuevo': entry.estadoOperativoNuevo || 'N/A',
      'Estado Técnico Anterior': entry.estadoTecnicoAnterior || 'N/A',
      'Estado Técnico Nuevo': entry.estadoTecnicoNuevo || 'N/A',
    };
  });

  // Crear workbook
  const ws = XLSX.utils.json_to_sheet(data);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Historial Equipos');

  // Ajustar ancho de columnas
  const colWidths = [
    { wch: 12 }, // ID
    { wch: 18 }, // Fecha
    { wch: 25 }, // Acción
    { wch: 40 }, // Equipo
    { wch: 15 }, // Código QR
    { wch: 20 }, // Ubicación
    { wch: 50 }, // Detalle
    { wch: 20 }, // Responsable
    { wch: 22 }, // Estado Op. Anterior
    { wch: 22 }, // Estado Op. Nuevo
    { wch: 22 }, // Estado Téc. Anterior
    { wch: 22 }, // Estado Téc. Nuevo
  ];
  ws['!cols'] = colWidths;

  // Generar buffer
  const buffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });

  // Retornar como archivo descargable
  return new NextResponse(buffer, {
    headers: {
      ...corsHeaders,
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="historial-equipos-${new Date().toISOString().split('T')[0]}.xlsx"`,
    },
  });
}

function generatePDF(historial: any[]) {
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
  doc.text(`Generado: ${new Date().toLocaleString('es-CL')}`, pageWidth / 2, y, { align: 'center' });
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
    doc.text(`${new Date(entry.fecha).toLocaleString('es-CL')} - ${entry.accion}`, margin + 2, y + 5);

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
      doc.text(`${entry.estadoTecnicoAnterior} → ${entry.estadoTecnicoNuevo}`, margin + 30, y);
      y += 4;
    }

    if (entry.estadoOperativoAnterior && entry.estadoOperativoNuevo) {
      doc.setFont('helvetica', 'bold');
      doc.text('Estado Operativo:', margin, y);
      doc.setFont('helvetica', 'normal');
      doc.text(`${entry.estadoOperativoAnterior} → ${entry.estadoOperativoNuevo}`, margin + 35, y);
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
  return new NextResponse(buffer, {
    headers: {
      ...corsHeaders,
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="historial-equipos-${new Date().toISOString().split('T')[0]}.pdf"`,
    },
  });
}
