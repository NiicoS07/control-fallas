import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth/config';
import { prisma } from '@/lib/prisma';
import { RolUsuario } from '@prisma/client';
import { sendActivationEmail } from '@/lib/email/send';

export async function POST(request: NextRequest) {
  try {
    const session = await getServerSession(authOptions);

    if (!session || (session.user as any).rol !== RolUsuario.ADMIN) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 403 });
    }

    const { userId } = await request.json();

    if (!userId) {
      return NextResponse.json(
        { error: 'ID de usuario es requerido' },
        { status: 400 }
      );
    }

    // Buscar usuario
    const usuario = await prisma.usuario.findUnique({
      where: { id: userId },
    });

    if (!usuario) {
      return NextResponse.json(
        { error: 'Usuario no encontrado' },
        { status: 404 }
      );
    }

    // Verificar que el email no esté verificado
    if (usuario.emailVerificado) {
      return NextResponse.json(
        { error: 'El email ya está verificado' },
        { status: 400 }
      );
    }

    // Verificar que tenga un token de verificación
    if (!usuario.tokenVerificacion) {
      return NextResponse.json(
        { error: 'No hay token de verificación disponible' },
        { status: 400 }
      );
    }

    // Reenviar email
    try {
      await sendActivationEmail(
        usuario.email,
        usuario.nombre,
        usuario.tokenVerificacion,
        usuario.rol
      );

      return NextResponse.json({
        success: true,
        message: 'Email de activación reenviado exitosamente',
      });
    } catch (emailError) {
      console.error('Error al reenviar email:', emailError);
      return NextResponse.json(
        { error: 'Error al enviar el email' },
        { status: 500 }
      );
    }
  } catch (error) {
    console.error('Error en resend-activation:', error);
    return NextResponse.json({ error: 'Error interno del servidor' }, { status: 500 });
  }
}
