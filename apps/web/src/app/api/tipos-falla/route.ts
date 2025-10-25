import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

// OPTIONS handler for CORS preflight
export async function OPTIONS() {
  return NextResponse.json({}, { headers: corsHeaders });
}

// GET /api/tipos-falla - Obtener todos los tipos de falla activos
export async function GET() {
  try {
    const tiposFalla = await prisma.tipoFalla.findMany({
      where: { activo: true },
      orderBy: { nombre: 'asc' },
      select: {
        id: true,
        nombre: true,
        descripcion: true,
      },
    });

    return NextResponse.json(tiposFalla, { headers: corsHeaders });
  } catch (error) {
    console.error('Error al obtener tipos de falla:', error);
    return NextResponse.json(
      { error: 'Error al obtener tipos de falla' },
      { status: 500, headers: corsHeaders }
    );
  }
}
