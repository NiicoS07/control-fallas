import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth/config';

// PUT /api/admin/tipos-falla/[id] - Actualizar tipo de falla
export async function PUT(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const session = await getServerSession(authOptions);

    if (!session?.user || (session.user as any).rol !== 'ADMIN') {
      return NextResponse.json(
        { error: 'No autorizado' },
        { status: 403 }
      );
    }

    const body = await req.json();
    const { nombre, descripcion, activo } = body;
    const id = parseInt(params.id);

    if (isNaN(id)) {
      return NextResponse.json(
        { error: 'ID inválido' },
        { status: 400 }
      );
    }

    // Verificar que el tipo de falla existe
    const tipoFalla = await prisma.tipoFalla.findUnique({
      where: { id },
    });

    if (!tipoFalla) {
      return NextResponse.json(
        { error: 'Tipo de falla no encontrado' },
        { status: 404 }
      );
    }

    // Si se está cambiando el nombre, verificar que no exista otro con ese nombre
    if (nombre && nombre.trim() !== tipoFalla.nombre) {
      const existente = await prisma.tipoFalla.findUnique({
        where: { nombre: nombre.trim() },
      });

      if (existente) {
        return NextResponse.json(
          { error: 'Ya existe un tipo de falla con ese nombre' },
          { status: 400 }
        );
      }
    }

    const actualizado = await prisma.tipoFalla.update({
      where: { id },
      data: {
        ...(nombre && { nombre: nombre.trim() }),
        ...(descripcion !== undefined && { descripcion: descripcion?.trim() || null }),
        ...(activo !== undefined && { activo }),
      },
    });

    return NextResponse.json(actualizado);
  } catch (error) {
    console.error('Error al actualizar tipo de falla:', error);
    return NextResponse.json(
      { error: 'Error al actualizar tipo de falla' },
      { status: 500 }
    );
  }
}

// DELETE /api/admin/tipos-falla/[id] - Eliminar tipo de falla
export async function DELETE(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const session = await getServerSession(authOptions);

    if (!session?.user || (session.user as any).rol !== 'ADMIN') {
      return NextResponse.json(
        { error: 'No autorizado' },
        { status: 403 }
      );
    }

    const id = parseInt(params.id);

    if (isNaN(id)) {
      return NextResponse.json(
        { error: 'ID inválido' },
        { status: 400 }
      );
    }

    // Verificar que el tipo de falla existe
    const tipoFalla = await prisma.tipoFalla.findUnique({
      where: { id },
      include: {
        _count: {
          select: { items: true },
        },
      },
    });

    if (!tipoFalla) {
      return NextResponse.json(
        { error: 'Tipo de falla no encontrado' },
        { status: 404 }
      );
    }

    // No permitir eliminar si tiene items asociados
    if (tipoFalla._count.items > 0) {
      return NextResponse.json(
        { error: 'No se puede eliminar un tipo de falla que tiene tickets asociados. Desactívalo en su lugar.' },
        { status: 400 }
      );
    }

    await prisma.tipoFalla.delete({
      where: { id },
    });

    return NextResponse.json({ message: 'Tipo de falla eliminado exitosamente' });
  } catch (error) {
    console.error('Error al eliminar tipo de falla:', error);
    return NextResponse.json(
      { error: 'Error al eliminar tipo de falla' },
      { status: 500 }
    );
  }
}
