import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { verifyPassword } from '@/lib/auth/password';
import { encode } from 'next-auth/jwt';

export async function POST(request: NextRequest) {
  try {
    const { email, password, callbackUrl, validateOnly } = await request.json();

    if (!email || !password) {
      return NextResponse.json(
        { error: 'Email y contraseña son requeridos' },
        { status: 400 }
      );
    }

    // Buscar usuario
    const usuario = await prisma.usuario.findUnique({
      where: { email },
    });

    if (!usuario) {
      return NextResponse.json(
        { error: 'Credenciales incorrectas' },
        { status: 401 }
      );
    }

    // Verificar que la cuenta esté activa
    if (!usuario.activo) {
      return NextResponse.json(
        { error: 'Esta cuenta ha sido desactivada' },
        { status: 401 }
      );
    }

    // Verificar que el email esté verificado
    if (!usuario.emailVerificado) {
      return NextResponse.json(
        { error: 'Debes activar tu cuenta antes de iniciar sesión. Revisa tu email.' },
        { status: 401 }
      );
    }

    // Verificar contraseña
    const isValid = await verifyPassword(password, usuario.passwordHash);

    if (!isValid) {
      return NextResponse.json(
        { error: 'Credenciales incorrectas' },
        { status: 401 }
      );
    }

    // Si solo es validación, retornar éxito sin crear sesión
    if (validateOnly) {
      return NextResponse.json({
        success: true,
        user: {
          email: usuario.email,
          name: `${usuario.nombre} ${usuario.apellido || ''}`.trim(),
        },
      });
    }

    // Actualizar último acceso
    await prisma.usuario.update({
      where: { id: usuario.id },
      data: { ultimoAcceso: new Date() },
    });

    // Crear token JWT encriptado con todos los campos que NextAuth espera
    const now = Math.floor(Date.now() / 1000);
    const sessionToken = {
      id: usuario.id,
      email: usuario.email,
      rol: usuario.rol,
      name: `${usuario.nombre} ${usuario.apellido || ''}`.trim(),
      sub: usuario.id, // Subject (ID del usuario) - requerido por NextAuth
      iat: now, // Issued at
      exp: now + (30 * 24 * 60 * 60), // Expiration (30 días)
      jti: crypto.randomUUID(), // JWT ID único
    };

    const token = await encode({
      token: sessionToken,
      secret: process.env.NEXTAUTH_SECRET!,
      maxAge: 30 * 24 * 60 * 60, // 30 días
    });

    // Determinar nombre de cookie según el entorno
    const cookieName = process.env.NODE_ENV === 'production'
      ? '__Secure-next-auth.session-token'
      : 'next-auth.session-token';

    // Crear respuesta JSON exitosa
    const redirectUrl = callbackUrl || '/inicio';
    const response = NextResponse.json({
      success: true,
      redirectUrl,
      user: {
        email: usuario.email,
        name: `${usuario.nombre} ${usuario.apellido || ''}`.trim(),
      },
    });

    // Establecer cookie de sesión (compatible con NextAuth)
    response.cookies.set(cookieName, token, {
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      maxAge: 30 * 24 * 60 * 60, // 30 días
      secure: process.env.NODE_ENV === 'production',
    });

    console.log(`✅ Login exitoso: ${usuario.email}`);
    console.log(`🍪 Cookie establecida: ${cookieName}`);
    console.log(`↪️  URL de redirección: ${redirectUrl}`);

    return response;
  } catch (error) {
    console.error('Error en custom-login:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor' },
      { status: 500 }
    );
  }
}
