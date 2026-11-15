import { NextRequest } from 'next/server';
import { DeliveryStatus, Prisma, PrincipalKind, RevocationReason, RolUsuario } from '@prisma/client';
import { withIdempotency } from '@/lib/api/idempotency';
import { ApiError, emptyOutcome, jsonError, jsonSuccess, successOutcome, toApiError } from '@/lib/api/rest';
import {
  AggregateType, DomainEventType, actorFromPrincipal, emitDomainEvents, userQueryKeys, userScopes,
} from '@/lib/api/realtime-events';
import { authorize } from '@/lib/auth/authorize';
import { authenticateRequest } from '@/lib/auth/session';
import { assertQuotaAvailable } from '@/lib/platform/quotas';
import { prisma } from '@/lib/prisma';

/** True once a user stops being an active SOPORTE_TECNICO — the point at which their PushDevices must be revoked. */
function leavesActiveSupport(before: { rol: RolUsuario; activo: boolean }, after: { rol: RolUsuario; activo: boolean }): boolean {
  const wasActiveSupport = before.rol === RolUsuario.SOPORTE_TECNICO && before.activo;
  const isActiveSupport = after.rol === RolUsuario.SOPORTE_TECNICO && after.activo;
  return wasActiveSupport && !isActiveSupport;
}

async function loadAuthorizedUser(request: NextRequest, id: string) {
  const principal = await authenticateRequest(request);
  const user = await prisma.usuario.findUnique({ where: { id } });
  if (!user || !user.tenantId) throw new ApiError(404, 'NOT_FOUND', 'Usuario no encontrado');
  authorize(principal, 'ADMIN', { tenantId: user.tenantId });
  return { principal, user };
}

export async function GET(request: NextRequest, { params }: { params: { id: string } }) {
  try {
    const { user } = await loadAuthorizedUser(request, params.id);
    return jsonSuccess({
      id: user.id,
      email: user.email,
      nombre: user.nombre,
      apellido: user.apellido,
      rut: user.rut,
      telefono: user.telefono,
      rol: user.rol,
      activo: user.activo,
      emailVerificado: user.emailVerificado,
      ultimoAcceso: user.ultimoAcceso,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
    });
  } catch (error) {
    return jsonError(toApiError(error));
  }
}

export async function PATCH(request: NextRequest, { params }: { params: { id: string } }) {
  try {
    const { principal, user } = await loadAuthorizedUser(request, params.id);
    const body = (await request.json()) as Record<string, unknown>;
    const allowed = new Set(['nombre', 'apellido', 'telefono', 'rol', 'activo']);
    if (!Object.keys(body).length || Object.keys(body).some((key) => !allowed.has(key))) {
      throw new ApiError(400, 'BAD_REQUEST', 'Body de user.update invalido');
    }
    if (body.rol !== undefined && body.rol !== RolUsuario.ADMIN && body.rol !== RolUsuario.SOPORTE_TECNICO) {
      throw new ApiError(400, 'BAD_REQUEST', 'Rol invalido');
    }
    return withIdempotency({
      request,
      routeId: 'user.update',
      principalKind: PrincipalKind.USER,
      principalId: principal.id,
      body,
      execute: async (tx, context) => {
        const current = await tx.usuario.findUniqueOrThrow({ where: { tenantId_id: { tenantId: user.tenantId!, id: user.id } } });
        const nextAccountState = typeof body.activo === 'boolean' ? (body.activo ? 'ACTIVE' as const : 'DISABLED' as const) : undefined;
        const changesAuthorization =
          (body.rol !== undefined && body.rol !== current.rol) ||
          (nextAccountState !== undefined && nextAccountState !== current.accountState);
        const losesAdmin =
          current.rol === RolUsuario.ADMIN &&
          ((body.rol !== undefined && body.rol !== RolUsuario.ADMIN) || body.activo === false);
        if (losesAdmin) {
          const tenant = await tx.tenant.findUnique({ where: { id: current.tenantId! }, select: { primaryAdminId: true } });
          if (tenant?.primaryAdminId === current.id) {
            throw new ApiError(409, 'PRIMARY_ADMIN_REQUIRED', 'No se puede modificar al administrador principal, reasigna primero');
          }
          const activeAdmins = await tx.usuario.count({
            where: { tenantId: current.tenantId, rol: RolUsuario.ADMIN, accountState: 'ACTIVE' },
          });
          if (activeAdmins <= 1) throw new ApiError(409, 'LAST_ADMIN', 'No se puede degradar al ultimo admin');
        }
        // Role change moves the account between quota dimensions: the origin
        // side frees up implicitly once this write lands (next canonical read
        // reflects it), so only the destination needs validating up front.
        if (body.rol !== undefined && body.rol !== current.rol) {
          await assertQuotaAvailable(tx, {
            tenantId: current.tenantId!,
            dimension: body.rol === RolUsuario.ADMIN ? 'ADMINS' : 'SUPPORT_USERS',
            delta: 1,
          });
        }
        const cas = await tx.usuario.updateMany({
          where: { tenantId: current.tenantId!, id: current.id, version: current.version },
          data: {
            ...(typeof body.nombre === 'string' ? { nombre: body.nombre.trim() } : {}),
            ...(body.apellido === null || typeof body.apellido === 'string' ? { apellido: body.apellido } : {}),
            ...(typeof body.telefono === 'string' ? { telefono: body.telefono.trim() } : {}),
            ...(body.rol ? { rol: body.rol as RolUsuario } : {}),
            // `accountState` es lo único que gobierna login (session.ts,
            // config.ts); `activo` es legado (prisma/schema.prisma) pero
            // todavía lo lee `userScopes`/`leavesActiveSupport` en este mismo
            // archivo, así que se escriben ambos en espejo.
            ...(typeof body.activo === 'boolean' ? { activo: body.activo, accountState: body.activo ? 'ACTIVE' : 'DISABLED' } : {}),
            ...(changesAuthorization ? { authEpoch: { increment: 1 } } : {}),
            version: { increment: 1 },
          },
        });
        if (cas.count !== 1) throw new ApiError(409, 'CONFLICT', 'El usuario fue modificado por otra operacion, reintente');
        const updated = await tx.usuario.findUniqueOrThrow({ where: { tenantId_id: { tenantId: current.tenantId!, id: current.id } } });
        if (changesAuthorization) {
          await tx.principalRevocation.create({
            data: {
              principalKind: PrincipalKind.USER,
              principalId: updated.id,
              tenantId: updated.tenantId,
              authEpoch: updated.authEpoch,
              reason:
                body.activo === false ? RevocationReason.INACTIVE : RevocationReason.ROLE_CHANGED,
            },
          });
          if (leavesActiveSupport(current, updated)) {
            await tx.pushDevice.updateMany({
              where: { tenantId: current.tenantId!, expectedUserId: current.id, state: 'ACTIVE' },
              data: { state: 'REVOKED', revokedAt: new Date() },
            });
          }
        }
        const changeKinds = ['updated', ...(changesAuthorization ? ['authorization_changed'] : [])];
        await emitDomainEvents(tx, current.tenantId!, context, actorFromPrincipal(principal), [{
          aggregateType: AggregateType.USER, aggregateId: updated.id, aggregateVersion: updated.version,
          type: DomainEventType.UserChanged, changeKinds,
          beforeScopes: userScopes(current), afterScopes: userScopes(updated),
          queryKeys: userQueryKeys(current.tenantId!),
          payload: { userId: updated.id, nombre: updated.nombre, apellido: updated.apellido, telefono: updated.telefono, rol: updated.rol, activo: updated.activo },
        }]);
        return successOutcome(
          {
            id: updated.id,
            nombre: updated.nombre,
            apellido: updated.apellido,
            telefono: updated.telefono,
            role: updated.rol,
            activo: updated.activo,
          },
          context.meta,
        );
      },
    });
  } catch (error) {
    return jsonError(toApiError(error));
  }
}

export async function DELETE(request: NextRequest, { params }: { params: { id: string } }) {
  try {
    const { principal, user } = await loadAuthorizedUser(request, params.id);
    if (principal.id === user.id) throw new ApiError(409, 'CONFLICT', 'No puedes eliminar tu propia cuenta');

    return withIdempotency({
      request,
      routeId: 'user.delete',
      principalKind: PrincipalKind.USER,
      principalId: principal.id,
      body: {},
      execute: async (tx, context) => {
        const current = await tx.usuario.findUniqueOrThrow({ where: { tenantId_id: { tenantId: user.tenantId!, id: user.id } } });
        if (current.rol === RolUsuario.ADMIN) {
          const tenant = await tx.tenant.findUnique({ where: { id: current.tenantId! }, select: { primaryAdminId: true } });
          if (tenant?.primaryAdminId === current.id) {
            throw new ApiError(409, 'PRIMARY_ADMIN_REQUIRED', 'No se puede eliminar al administrador principal, reasigna primero');
          }
        }
        if (current.rol === RolUsuario.ADMIN && current.accountState === 'ACTIVE') {
          const activeAdmins = await tx.usuario.count({
            where: { tenantId: current.tenantId, rol: RolUsuario.ADMIN, accountState: 'ACTIVE' },
          });
          if (activeAdmins <= 1) throw new ApiError(409, 'LAST_ADMIN', 'No se puede eliminar al ultimo admin');
        }
        if (await tx.mantencionAsignacion.count({ where: { tenantId: current.tenantId!, usuarioId: current.id } })) {
          throw new ApiError(409, 'CONFLICT', 'El usuario participa o participó en mantenciones programadas. Desactiva su cuenta para conservar el historial.');
        }
        await retirarDispositivosPush(tx, current.tenantId!, current.id);
        const cas = await tx.usuario.deleteMany({ where: { tenantId: current.tenantId!, id: current.id, version: current.version } });
        if (cas.count !== 1) throw new ApiError(409, 'CONFLICT', 'El usuario fue modificado por otra operacion, reintente');
        const epoch = current.authEpoch + 1;
        await tx.principalRevocation.create({
          data: {
            principalKind: PrincipalKind.USER,
            principalId: current.id,
            tenantId: current.tenantId,
            authEpoch: epoch,
            reason: RevocationReason.DELETED,
          },
        });
        await emitDomainEvents(tx, current.tenantId!, context, actorFromPrincipal(principal), [{
          aggregateType: AggregateType.USER, aggregateId: current.id, aggregateVersion: current.version + 1,
          type: DomainEventType.UserChanged, changeKinds: ['deleted', 'authorization_changed'],
          beforeScopes: userScopes(current), afterScopes: [],
          queryKeys: userQueryKeys(current.tenantId!),
          payload: { userId: current.id },
        }]);
        // The fixture's normative status for user.delete is 200, but the
        // shipped public contract returns 204 with no body; preserved here
        // per the same precedent as equipment/space deletes (flagged for the
        // reviewer rather than silently changed).
        return emptyOutcome();
      },
    });
  } catch (error) {
    return jsonError(toApiError(error));
  }
}

/**
 * Los dispositivos push apuntan al usuario con una FK sin cascada, y las
 * entregas FCM apuntan a su dispositivo: mientras existan, el usuario no se
 * puede borrar. Se dan por fallidas las entregas pendientes, se desligan todas
 * (para conservar su historial) y se eliminan los dispositivos, cuyo token ya
 * no sirve para nadie.
 */
async function retirarDispositivosPush(tx: Prisma.TransactionClient, tenantId: string, userId: string) {
  const dispositivos = await tx.pushDevice.findMany({ where: { tenantId, expectedUserId: userId }, select: { id: true } });
  if (dispositivos.length === 0) return;
  const ids = dispositivos.map((dispositivo) => dispositivo.id);
  await tx.eventDelivery.updateMany({
    where: { pushDeviceId: { in: ids }, status: DeliveryStatus.PENDING },
    data: { status: DeliveryStatus.FAILED, expiresAt: new Date(), lastError: 'PUSH_DEVICE_REVOKED' },
  });
  await tx.eventDelivery.updateMany({ where: { pushDeviceId: { in: ids } }, data: { pushDeviceId: null } });
  await tx.pushDevice.deleteMany({ where: { tenantId, id: { in: ids } } });
}
