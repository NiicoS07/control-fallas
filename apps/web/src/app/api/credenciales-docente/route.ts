import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth/config';
import { prisma } from '@/lib/prisma';
import { RolUsuario } from '@prisma/client';
import { hashPassword } from '@/lib/auth/password';
import { registrarAuditoria, obtenerInfoRequest } from '@/lib/audit';

export async function GET(request: NextRequest) {
  try {
    const session = await getServerSession(authOptions);

    if (!session || (session.user as any).rol !== RolUsuario.ADMIN) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 403 });
    }

    const credenciales = await prisma.credencialDocente.findMany({
      select: {
        id: true,
        username: true,
        activo: true,
        descripcion: true,
        createdAt: true,
        updatedAt: true,
        _count: {
          select: {
            equiposAsignados: true,
          },
        },
      },
      orderBy: {
        createdAt: 'desc',
      },
    });

    return NextResponse.json(credenciales);
  } catch (error) {
    console.error('Error al obtener credenciales:', error);
    return NextResponse.json({ error: 'Error interno del servidor' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const session = await getServerSession(authOptions);

    if (!session || (session.user as any).rol !== RolUsuario.ADMIN) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 403 });
    }

    const { username, password, descripcion } = await request.json();

    // Validaciones
    if (!username || !password) {
      return NextResponse.json(
        { error: 'Nombre de usuario y contraseña son requeridos' },
        { status: 400 }
      );
    }

    // Verificar que el username no exista
    const existingCredential = await prisma.credencialDocente.findUnique({
      where: { username },
    });

    if (existingCredential) {
      return NextResponse.json(
        { error: 'Ya existe una credencial con este nombre de usuario' },
        { status: 400 }
      );
    }

    // Hashear contraseña
    const passwordHash = await hashPassword(password);

    // Crear credencial
    const credencial = await prisma.credencialDocente.create({
      data: {
        username,
        passwordHash,
        descripcion,
        activo: true,
        creadoPor: (session.user as any).id,
      },
    });

    // Registrar auditoría
    const { ipAddress, userAgent } = obtenerInfoRequest(request);
    await registrarAuditoria({
      accion: 'CREAR',
      entidad: 'CredencialDocente',
      entidadId: credencial.id,
      usuarioId: (session.user as any).id,
      usuarioNombre: session.user?.name || 'Sistema',
      usuarioTipo: (session.user as any).rol,
      descripcion: `Credencial docente "${username}" creada`,
      metadata: { username, descripcion },
      ipAddress,
      userAgent,
    });

    return NextResponse.json({
      success: true,
      credencial: {
        id: credencial.id,
        username: credencial.username,
        descripcion: credencial.descripcion,
      },
      message: 'Credencial docente creada exitosamente',
    });
  } catch (error) {
    console.error('Error al crear credencial:', error);
    return NextResponse.json({ error: 'Error interno del servidor' }, { status: 500 });
  }
}
