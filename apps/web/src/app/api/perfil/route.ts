import { NextRequest } from 'next/server';
import { authenticateRequest } from '@/lib/auth/session';
import { ApiError, jsonSuccess, successOutcome, toApiError } from '@/lib/api/rest';
import { prisma } from '@/lib/prisma';
import { withIdempotency, PrincipalKind } from '@/lib/api/idempotency';
import { principalName } from '@/lib/api/ticket-command';

export async function GET(request: NextRequest) {
  try {
    const principal = await authenticateRequest(request);
    if (principal.kind !== 'USER' || !principal.tenantId) throw new ApiError(403, 'FORBIDDEN', 'Operacion no autorizada');
    const perfil = await prisma.usuario.findFirst({ where: { id: principal.id, tenantId: principal.tenantId }, select: { id: true, nombre: true, apellido: true, email: true, rut: true, telefono: true, rol: true, version: true, tenant: { select: { nombre: true } } } });
    if (!perfil) throw new ApiError(404, 'NOT_FOUND', 'Usuario no encontrado');
    return jsonSuccess({ perfil });
  } catch (error) { return toApiError(error); }
}

export async function PATCH(request: NextRequest) {
  try {
    const principal = await authenticateRequest(request);
    if (principal.kind !== 'USER' || !principal.tenantId) throw new ApiError(403, 'FORBIDDEN', 'Operacion no autorizada');
    const body = await request.json();
    if (!body || Object.keys(body).some((key) => !['nombre', 'apellido', 'telefono', 'version'].includes(key))) throw new ApiError(400, 'BAD_REQUEST', 'Campos invalidos');
    const nombre = typeof body.nombre === 'string' ? body.nombre.trim() : '';
    const apellido = typeof body.apellido === 'string' ? body.apellido.trim() : '';
    const telefono = typeof body.telefono === 'string' ? body.telefono.trim() : '';
    if (!nombre || nombre.length > 80 || !/^[\p{L} .'-]+$/u.test(nombre) || apellido.length > 80 || (apellido && !/^[\p{L} .'-]+$/u.test(apellido)) || telefono.length > 24 || !/^\+?[0-9\s().-]{7,24}$/.test(telefono) || !Number.isInteger(body.version)) throw new ApiError(400, 'BAD_REQUEST', 'Revisa los datos ingresados');
    return withIdempotency({ request, routeId: 'perfil.update', principalKind: PrincipalKind.USER, principalId: principal.id, body,
      execute: async (tx, context) => {
        const before = await tx.usuario.findFirst({ where: { id: principal.id, tenantId: principal.tenantId }, select: { id: true, nombre: true, apellido: true, version: true } });
        if (!before) throw new ApiError(404, 'NOT_FOUND', 'Usuario no encontrado');
        if (before.version !== body.version) throw new ApiError(409, 'USER_VERSION_CONFLICT', 'Tus datos cambiaron. Recarga e intenta de nuevo.');
        const changed = await tx.usuario.updateMany({ where: { id: principal.id, tenantId: principal.tenantId, version: body.version }, data: { nombre, apellido: apellido || null, telefono, version: { increment: 1 } } });
        if (changed.count !== 1) throw new ApiError(409, 'USER_VERSION_CONFLICT', 'Tus datos cambiaron. Recarga e intenta de nuevo.');
        const perfil = await tx.usuario.findUniqueOrThrow({ where: { id: principal.id }, select: { id: true, nombre: true, apellido: true, email: true, rut: true, telefono: true, rol: true, version: true } });
        await tx.auditLog.create({ data: { tenantId: principal.tenantId!, accion: 'PERFIL_ACTUALIZAR', entidad: 'Usuario', entidadId: principal.id, usuarioId: principal.id, usuarioNombre: principalName(principal), usuarioTipo: principal.role, descripcion: 'Actualizó sus datos personales', metadata: { antes: { nombre: before.nombre, apellido: before.apellido }, despues: { nombre, apellido } } } });
        return successOutcome({ perfil }, context.meta);
      } });
  } catch (error) { return toApiError(error); }
}
