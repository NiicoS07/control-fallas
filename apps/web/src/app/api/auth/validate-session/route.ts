import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth/config';
import { prisma } from '@/lib/prisma';

export async function GET() {
  try {
    const session = await getServerSession(authOptions);

    // Si no hay sesión, retornar error
    if (!session || !session.user) {
      return NextResponse.json({ error: 'No autenticado' }, { status: 401 });
    }

    // Validar que el usuario exista y esté activo
    const usuario = await prisma.usuario.findUnique({
      where: { id: (session.user as any).id },
      select: {
        id: true,
        activo: true,
        emailVerificado: true,
      },
    });

    // Si el usuario no existe o está inactivo
    if (!usuario || !usuario.activo) {
      return NextResponse.json(
        { error: 'Usuario inactivo o eliminado' },
        { status: 401 }
      );
    }

    // Sesión válida
    return NextResponse.json({ valid: true });
  } catch (error) {
    console.error('Error validando sesión:', error);
    return NextResponse.json({ error: 'Error interno del servidor' }, { status: 500 });
  }
}
