import { prisma } from '@/lib/prisma';

interface AuditLogData {
  accion: string;
  entidad: string;
  entidadId?: string | number | null;
  usuarioId?: string | null;
  usuarioNombre?: string | null;
  usuarioTipo?: string | null;
  descripcion: string;
  metadata?: any;
  ipAddress?: string | null;
  userAgent?: string | null;
}

/**
 * Función utilitaria para registrar eventos de auditoría
 *
 * @example
 * await registrarAuditoria({
 *   accion: 'CREAR',
 *   entidad: 'Usuario',
 *   entidadId: nuevoUsuario.id,
 *   usuarioId: session.user.id,
 *   usuarioNombre: session.user.name,
 *   usuarioTipo: session.user.rol,
 *   descripcion: `Usuario ${nuevoUsuario.email} creado`,
 *   metadata: { email: nuevoUsuario.email, rol: nuevoUsuario.rol },
 * });
 */
export async function registrarAuditoria(data: AuditLogData): Promise<void> {
  try {
    await prisma.auditLog.create({
      data: {
        accion: data.accion,
        entidad: data.entidad,
        entidadId: data.entidadId ? String(data.entidadId) : null,
        usuarioId: data.usuarioId || null,
        usuarioNombre: data.usuarioNombre || null,
        usuarioTipo: data.usuarioTipo || null,
        descripcion: data.descripcion,
        metadata: data.metadata || null,
        ipAddress: data.ipAddress || null,
        userAgent: data.userAgent || null,
      },
    });
  } catch (error) {
    // No fallar si la auditoría falla, solo registrar el error
    console.error('Error al registrar auditoría:', error);
  }
}

/**
 * Función para obtener IP y User-Agent de un NextRequest
 */
export function obtenerInfoRequest(req: Request): {
  ipAddress: string | null;
  userAgent: string | null;
} {
  const headers = req.headers;
  return {
    ipAddress: headers.get('x-forwarded-for') || headers.get('x-real-ip') || null,
    userAgent: headers.get('user-agent') || null,
  };
}
