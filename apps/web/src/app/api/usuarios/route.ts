import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth/config';
import { prisma } from '@/lib/prisma';
import { RolUsuario } from '@prisma/client';
import { hashPassword, generateTempPassword } from '@/lib/auth/password';
import { generateVerificationToken, getTokenExpiration, generateDocenteCode } from '@/lib/auth/tokens';
import { sendActivationEmail } from '@/lib/email/send';
import { registrarAuditoria, obtenerInfoRequest } from '@/lib/audit';

export async function GET(request: NextRequest) {
  try {
    const session = await getServerSession(authOptions);

    if (!session || (session.user as any).rol !== RolUsuario.ADMIN) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 403 });
    }

    const usuarios = await prisma.usuario.findMany({
      select: {
        id: true,
        email: true,
        nombre: true,
        apellido: true,
        rut: true,
        telefono: true,
        rol: true,
        activo: true,
        emailVerificado: true,
        ultimoAcceso: true,
        createdAt: true,
      },
      orderBy: {
        createdAt: 'desc',
      },
    });

    return NextResponse.json(usuarios);
  } catch (error) {
    console.error('Error al obtener usuarios:', error);
    return NextResponse.json({ error: 'Error interno del servidor' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const session = await getServerSession(authOptions);

    if (!session || (session.user as any).rol !== RolUsuario.ADMIN) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 403 });
    }

    const { email, nombre, apellido, rut, telefono, rol } = await request.json();

    // Validaciones
    if (!email || !nombre || !rol) {
      return NextResponse.json(
        { error: 'Email, nombre y rol son requeridos' },
        { status: 400 }
      );
    }

    if (!rut || !telefono) {
      return NextResponse.json(
        { error: 'RUT y teléfono son requeridos' },
        { status: 400 }
      );
    }

    // Verificar que el email no exista
    const existingUser = await prisma.usuario.findUnique({
      where: { email },
    });

    if (existingUser) {
      return NextResponse.json(
        { error: 'Ya existe un usuario con este email' },
        { status: 400 }
      );
    }

    // Verificar que el RUT no exista
    const existingRut = await prisma.usuario.findUnique({
      where: { rut },
    });

    if (existingRut) {
      return NextResponse.json(
        { error: 'Ya existe un usuario con este RUT' },
        { status: 400 }
      );
    }

    // Generar contraseña temporal
    const tempPassword = generateTempPassword();
    const passwordHash = await hashPassword(tempPassword);

    // Para ADMIN y SOPORTE_TECNICO, crear con token de activación y enviar email
    const tokenVerificacion = generateVerificationToken();
    const tokenExpiracion = getTokenExpiration(48); // 48 horas

    const usuario = await prisma.usuario.create({
      data: {
        email,
        nombre,
        apellido,
        rut,
        telefono,
        rol,
        passwordHash, // Temporal, se reemplazará cuando active la cuenta
        tokenVerificacion,
        tokenExpiracion,
        emailVerificado: false,
        activo: false, // Se activará cuando verifique el email
        creadoPor: (session.user as any).id,
      },
    });

    // Enviar email de activación
    try {
      await sendActivationEmail(email, nombre, tokenVerificacion, rol);
    } catch (emailError) {
      console.error('Error al enviar email de activación:', emailError);
      // No fallar la creación del usuario si falla el email
      // El admin puede reenviar el email más tarde
    }

    // Registrar auditoría
    const { ipAddress, userAgent } = obtenerInfoRequest(request);
    await registrarAuditoria({
      accion: 'CREAR',
      entidad: 'Usuario',
      entidadId: usuario.id,
      usuarioId: (session.user as any).id,
      usuarioNombre: (session.user as any).name || 'Admin',
      usuarioTipo: (session.user as any).rol,
      descripcion: `Usuario ${usuario.nombre} (${usuario.email}) creado con rol ${usuario.rol}`,
      metadata: {
        email: usuario.email,
        rol: usuario.rol,
        rut: usuario.rut,
      },
      ipAddress,
      userAgent,
    });

    return NextResponse.json({
      success: true,
      usuario: {
        id: usuario.id,
        email: usuario.email,
        nombre: usuario.nombre,
        rol: usuario.rol,
      },
      message: 'Usuario creado. Se ha enviado un email de activación.',
    });
  } catch (error) {
    console.error('Error al crear usuario:', error);
    return NextResponse.json({ error: 'Error interno del servidor' }, { status: 500 });
  }
}
