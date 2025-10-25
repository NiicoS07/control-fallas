import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import crypto from 'crypto';
import { sendPasswordResetEmail } from '@/lib/email/send';

export async function POST(request: NextRequest) {
  try {
    const { email } = await request.json();

    if (!email) {
      return NextResponse.json(
        { error: 'El correo electrónico es requerido' },
        { status: 400 }
      );
    }

    // Buscar usuario por email
    const user = await prisma.usuario.findUnique({
      where: { email: email.toLowerCase() },
    });

    // Por seguridad, siempre devolvemos éxito aunque el usuario no exista
    if (!user) {
      return NextResponse.json({
        message: 'Si el correo existe, recibirás un enlace de restablecimiento',
      });
    }

    // Solo permitir reset para usuarios activos
    if (!user.activo) {
      return NextResponse.json(
        { error: 'Tu cuenta no está activa. Contacta al administrador.' },
        { status: 403 }
      );
    }

    // Generar token único
    const resetToken = crypto.randomBytes(32).toString('hex');
    const resetTokenExpiry = new Date(Date.now() + 3600000); // 1 hora

    // Guardar token en la base de datos
    await prisma.usuario.update({
      where: { id: user.id },
      data: {
        tokenResetPass: resetToken,
        tokenResetExpira: resetTokenExpiry,
      },
    });

    // Enviar email con el enlace de reset
    await sendPasswordResetEmail(user.email, user.nombre, resetToken);

    return NextResponse.json({
      message: 'Si el correo existe, recibirás un enlace de restablecimiento',
    });
  } catch (error) {
    console.error('Error en forgot-password:', error);
    return NextResponse.json(
      { error: 'Error al procesar la solicitud' },
      { status: 500 }
    );
  }
}
