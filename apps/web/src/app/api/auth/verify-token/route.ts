import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { isTokenExpired } from '@/lib/auth/tokens';

export async function POST(request: NextRequest) {
  try {
    const { token } = await request.json();

    if (!token) {
      return NextResponse.json({ error: 'Token requerido' }, { status: 400 });
    }

    // Buscar usuario por token de verificación
    const usuario = await prisma.usuario.findUnique({
      where: { tokenVerificacion: token },
    });

    if (!usuario) {
      return NextResponse.json({ error: 'Token inválido' }, { status: 404 });
    }

    // Verificar si el token ha expirado
    if (isTokenExpired(usuario.tokenExpiracion)) {
      return NextResponse.json({ error: 'Token expirado' }, { status: 410 });
    }

    // Verificar si la cuenta ya está verificada
    if (usuario.emailVerificado) {
      return NextResponse.json(
        { error: 'Esta cuenta ya ha sido activada' },
        { status: 400 }
      );
    }

    return NextResponse.json({ success: true }, { status: 200 });
  } catch (error) {
    console.error('Error al verificar token:', error);
    return NextResponse.json({ error: 'Error interno del servidor' }, { status: 500 });
  }
}
