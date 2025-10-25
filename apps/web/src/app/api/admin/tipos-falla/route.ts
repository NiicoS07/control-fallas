import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth/config';

// GET /api/admin/tipos-falla - Obtener todos los tipos de falla (admin)
export async function GET(req: NextRequest) {
  try {
    const session = await getServerSession(authOptions);

    if (!session?.user || (session.user as any).rol !== 'ADMIN') {
      return NextResponse.json(
        { error: 'No autorizado' },
        { status: 403 }
      );
    }

    const tiposFalla = await prisma.tipoFalla.findMany({
      orderBy: { nombre: 'asc' },
      include: {
        _count: {
          select: { items: true },
        },
      },
    });

    return NextResponse.json(tiposFalla);
  } catch (error) {
    console.error('Error al obtener tipos de falla:', error);
    return NextResponse.json(
      { error: 'Error al obtener tipos de falla' },
      { status: 500 }
    );
  }
}

// POST /api/admin/tipos-falla - Crear nuevo tipo de falla
export async function POST(req: NextRequest) {
  try {
    const session = await getServerSession(authOptions);

    if (!session?.user || (session.user as any).rol !== 'ADMIN') {
      return NextResponse.json(
        { error: 'No autorizado' },
        { status: 403 }
      );
    }

    const body = await req.json();
    const { nombre, descripcion } = body;

    if (!nombre || !nombre.trim()) {
      return NextResponse.json(
        { error: 'El nombre es requerido' },
        { status: 400 }
      );
    }

    // Verificar que no exista un tipo de falla con el mismo nombre
    const existente = await prisma.tipoFalla.findUnique({
      where: { nombre: nombre.trim() },
    });

    if (existente) {
      return NextResponse.json(
        { error: 'Ya existe un tipo de falla con ese nombre' },
        { status: 400 }
      );
    }

    const tipoFalla = await prisma.tipoFalla.create({
      data: {
        nombre: nombre.trim(),
        descripcion: descripcion?.trim() || null,
      },
    });

    return NextResponse.json(tipoFalla, { status: 201 });
  } catch (error) {
    console.error('Error al crear tipo de falla:', error);
    return NextResponse.json(
      { error: 'Error al crear tipo de falla' },
      { status: 500 }
    );
  }
}
