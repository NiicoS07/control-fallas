import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { hashPassword, validatePassword } from '@/lib/auth/password';
import { isTokenExpired } from '@/lib/auth/tokens';

export async function POST(request: NextRequest) {
  try {
    const { token, password } = await request.json();

    if (!token || !password) {
      return NextResponse.json(
        { error: 'Token y contraseña son requeridos' },
        { status: 400 }
      );
    }

    // Validar la contraseña
    const validation = validatePassword(password);
    if (!validation.valid) {
      return NextResponse.json(
        { error: 'Contraseña inválida', details: validation.errors },
        { status: 400 }
      );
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

    // Hash de la nueva contraseña
    const passwordHash = await hashPassword(password);

    // Actualizar el usuario: activar cuenta y establecer contraseña
    await prisma.usuario.update({
      where: { id: usuario.id },
      data: {
        passwordHash,
        emailVerificado: true,
        tokenVerificacion: null,
        tokenExpiracion: null,
        activo: true,
      },
    });

    return NextResponse.json(
      { success: true, message: 'Cuenta activada exitosamente' },
      { status: 200 }
    );
  } catch (error) {
    console.error('Error al activar cuenta:', error);
    return NextResponse.json({ error: 'Error interno del servidor' }, { status: 500 });
  }
}
