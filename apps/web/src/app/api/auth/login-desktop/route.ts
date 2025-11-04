import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { verifyPassword } from '@/lib/auth/password';
import { sign } from 'jsonwebtoken';

export async function POST(request: NextRequest) {
  try {
    const { username, password } = await request.json();

    if (!username || !password) {
      return NextResponse.json(
        { error: 'Usuario y contrasena son requeridos' },
        { status: 400 }
      );
    }

    const credencial = await prisma.credencialDocente.findUnique({
      where: { username },
      include: {
        equiposAsignados: {
          select: {
            id: true,
            tipo: { select: { nombre: true } },
            laboratorio: {
              select: {
                id: true,
                nombre: true,
              },
            },
          },
        },
      },
    });

    if (!credencial) {
      return NextResponse.json(
        { error: 'Credencial no encontrada' },
        { status: 401 }
      );
    }

    if (!credencial.activo) {
      return NextResponse.json(
        { error: 'Esta credencial ha sido desactivada' },
        { status: 401 }
      );
    }

    const isValid = await verifyPassword(password, credencial.passwordHash);

    if (!isValid) {
      return NextResponse.json(
        { error: 'Contrasena incorrecta' },
        { status: 401 }
      );
    }

    const token = sign(
      {
        id: credencial.id,
        username: credencial.username,
        credencialDocenteId: credencial.id,
        type: 'DESKTOP_CREDENTIAL',
      },
      process.env.NEXTAUTH_SECRET!,
      { expiresIn: '30d' }
    );

    return NextResponse.json({
      success: true,
      token,
      credencial: {
        id: credencial.id,
        username: credencial.username,
        descripcion: credencial.descripcion,
        equiposAsignados: credencial.equiposAsignados,
      },
    });
  } catch (error) {
    console.error('Error en login desktop:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor' },
      { status: 500 }
    );
  }
}
