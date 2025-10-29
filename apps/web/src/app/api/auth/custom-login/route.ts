import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { verifyPassword } from '@/lib/auth/password';
import { encode } from 'next-auth/jwt';

export async function POST(request: NextRequest) {
  try {
    const { email, password, callbackUrl, validateOnly } = await request.json();

    if (!email || !password) {
      return NextResponse.json(
        { error: 'Email y contrasena son requeridos' },
        { status: 400 }
      );
    }

    const usuario = await prisma.usuario.findUnique({
      where: { email },
    });

    if (!usuario) {
      return NextResponse.json(
        { error: 'Credenciales incorrectas' },
        { status: 401 }
      );
    }

    if (!usuario.activo) {
      return NextResponse.json(
        { error: 'Esta cuenta ha sido desactivada' },
        { status: 401 }
      );
    }

    if (!usuario.emailVerificado) {
      return NextResponse.json(
        { error: 'Debes activar tu cuenta antes de iniciar sesion. Revisa tu email.' },
        { status: 401 }
      );
    }

    const isValid = await verifyPassword(password, usuario.passwordHash);

    if (!isValid) {
      return NextResponse.json(
        { error: 'Credenciales incorrectas' },
        { status: 401 }
      );
    }

    const userPayload = {
      id: usuario.id,
      email: usuario.email,
      name: `${usuario.nombre} ${usuario.apellido || ''}`.trim(),
      rol: usuario.rol,
    };

    if (validateOnly) {
      return NextResponse.json({
        success: true,
        user: userPayload,
      });
    }

    await prisma.usuario.update({
      where: { id: usuario.id },
      data: { ultimoAcceso: new Date() },
    });

    const now = Math.floor(Date.now() / 1000);
    const sessionToken = {
      id: usuario.id,
      email: usuario.email,
      rol: usuario.rol,
      name: userPayload.name,
      sub: usuario.id,
      iat: now,
      exp: now + 30 * 24 * 60 * 60,
      jti: crypto.randomUUID(),
    };

    const token = await encode({
      token: sessionToken,
      secret: process.env.NEXTAUTH_SECRET!,
      maxAge: 30 * 24 * 60 * 60,
    });

    const cookieName =
      process.env.NODE_ENV === 'production'
        ? '__Secure-next-auth.session-token'
        : 'next-auth.session-token';

    const redirectUrl = callbackUrl || '/inicio';
    const response = NextResponse.json({
      success: true,
      redirectUrl,
      user: userPayload,
      sessionToken: token,
    });

    response.cookies.set(cookieName, token, {
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      maxAge: 30 * 24 * 60 * 60,
      secure: process.env.NODE_ENV === 'production',
    });

    return response;
  } catch (error) {
    console.error('Error en custom-login:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor' },
      { status: 500 }
    );
  }
}
