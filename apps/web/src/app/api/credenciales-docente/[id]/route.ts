import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth/config';
import { prisma } from '@/lib/prisma';
import { RolUsuario } from '@prisma/client';
import { registrarAuditoria, obtenerInfoRequest } from '@/lib/audit';

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> | { id: string } }
) {
  try {
    const session = await getServerSession(authOptions);

    if (!session || (session.user as any).rol !== RolUsuario.ADMIN) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 403 });
    }

    const resolvedParams = params instanceof Promise ? await params : params;
    const { id } = resolvedParams;
    const { activo } = await request.json();

    if (typeof activo !== 'boolean') {
      return NextResponse.json(
        { error: 'El campo activo debe ser un booleano' },
        { status: 400 }
      );
    }

    const credencial = await prisma.credencialDocente.update({
      where: { id },
      data: { activo },
    });

    // Registrar auditoría
    const { ipAddress, userAgent } = obtenerInfoRequest(request);
    await registrarAuditoria({
      accion: 'ACTUALIZAR',
      entidad: 'CredencialDocente',
      entidadId: id,
      usuarioId: (session.user as any).id,
      usuarioNombre: session.user?.name || 'Sistema',
      usuarioTipo: (session.user as any).rol,
      descripcion: `Credencial docente ID ${id} ${activo ? 'activada' : 'desactivada'}`,
      metadata: { activo },
      ipAddress,
      userAgent,
    });

    return NextResponse.json(credencial);
  } catch (error) {
    console.error('Error al actualizar credencial:', error);
    return NextResponse.json({ error: 'Error interno del servidor' }, { status: 500 });
  }
}
