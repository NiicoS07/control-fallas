import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';

export async function POST(request: NextRequest) {
  try {
    const { token } = await request.json();

    if (!token) {
      return NextResponse.json(
        { error: 'Token es requerido' },
        { status: 400 }
      );
    }

    // Buscar usuario con el token
    const user = await prisma.usuario.findUnique({
      where: { tokenResetPass: token },
    });

    if (!user) {
      return NextResponse.json(
        { error: 'Token inválido' },
        { status: 404 }
      );
    }

    // Verificar si el token ha expirado
    if (!user.tokenResetExpira || user.tokenResetExpira < new Date()) {
      return NextResponse.json(
        { error: 'El token ha expirado' },
        { status: 410 }
      );
    }

    return NextResponse.json({ valid: true });
  } catch (error) {
    console.error('Error al validar token:', error);
    return NextResponse.json(
      { error: 'Error al validar el token' },
      { status: 500 }
    );
  }
}
