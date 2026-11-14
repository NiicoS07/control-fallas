import { NextRequest } from "next/server";
import { ApiError, jsonError, jsonSuccess, successOutcome, toApiError } from "@/lib/api/rest";
import { withIdempotency, PrincipalKind } from "@/lib/api/idempotency";
import { authenticateRequest } from "@/lib/auth/session";
import { enforceAuthRateLimit } from "@/lib/auth/rate-limit";
import { prisma } from "@/lib/prisma";
import { principalName } from "@/lib/api/ticket-command";
import { validarPerfilEntrada } from "@/lib/usuarios/perfil";

const PERFIL_SELECT = {
  id: true,
  nombre: true,
  apellido: true,
  email: true,
  rut: true,
  telefono: true,
  rol: true,
  version: true,
} as const;

export async function GET(request: NextRequest) {
  try {
    const principal = await authenticateRequest(request);
    if (principal.kind !== "USER" || !principal.tenantId) {
      throw new ApiError(403, "FORBIDDEN", "Operación no autorizada");
    }
    await enforceAuthRateLimit(request, "perfil.read", principal.id, 60);
    const perfil = await prisma.usuario.findFirst({
      where: { id: principal.id, tenantId: principal.tenantId },
      select: { ...PERFIL_SELECT, tenant: { select: { nombre: true } } },
    });
    if (!perfil) throw new ApiError(404, "NOT_FOUND", "Usuario no encontrado");
    return jsonSuccess({ perfil });
  } catch (error) {
    return jsonError(toApiError(error));
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const principal = await authenticateRequest(request);
    if (principal.kind !== "USER" || !principal.tenantId) {
      throw new ApiError(403, "FORBIDDEN", "Operación no autorizada");
    }
    const tenantId = principal.tenantId;
    await enforceAuthRateLimit(request, "perfil.update", principal.id, 10);
    const body: unknown = await request.json();
    const validated = validarPerfilEntrada(body);
    if (!validated.ok) {
      throw new ApiError(400, "BAD_REQUEST", "Revisa los datos ingresados");
    }
    const { nombre, apellido, telefono, version } = validated.value;

    return withIdempotency({
      request,
      routeId: "perfil.update",
      principalKind: PrincipalKind.USER,
      principalId: principal.id,
      body: validated.value,
      execute: async (tx, context) => {
        const before = await tx.usuario.findFirst({
          where: { id: principal.id, tenantId: principal.tenantId },
          select: { nombre: true, apellido: true, version: true },
        });
        if (!before) throw new ApiError(404, "NOT_FOUND", "Usuario no encontrado");
        if (before.version !== version) {
          throw new ApiError(409, "USER_VERSION_CONFLICT", "Tus datos cambiaron. Recarga e intenta de nuevo.");
        }
        const changed = await tx.usuario.updateMany({
          where: { id: principal.id, tenantId, version },
          data: { nombre, apellido: apellido || null, telefono, version: { increment: 1 } },
        });
        if (changed.count !== 1) {
          throw new ApiError(409, "USER_VERSION_CONFLICT", "Tus datos cambiaron. Recarga e intenta de nuevo.");
        }
        const perfil = await tx.usuario.findUniqueOrThrow({
          where: { id: principal.id },
          select: PERFIL_SELECT,
        });
        await tx.auditLog.create({
          data: {
            tenantId,
            accion: "PERFIL_ACTUALIZAR",
            entidad: "Usuario",
            entidadId: principal.id,
            usuarioId: principal.id,
            usuarioNombre: principalName(principal),
            usuarioTipo: principal.role,
            descripcion: "Actualizó sus datos personales",
            metadata: {
              antes: { nombre: before.nombre, apellido: before.apellido },
              despues: { nombre, apellido },
            },
          },
        });
        return successOutcome({ perfil }, context.meta);
      },
    });
  } catch (error) {
    return jsonError(toApiError(error));
  }
}
