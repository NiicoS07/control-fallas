import { randomBytes } from 'crypto';
import { NextRequest } from 'next/server';
import { AuthMailTemplate, EventActorKind, PrincipalKind, RolUsuario } from '@prisma/client';
import { withIdempotency } from '@/lib/api/idempotency';
import { ApiError, jsonError, jsonSuccess, successOutcome, toApiError } from '@/lib/api/rest';
import { AggregateType, DomainEventType, emitDomainEvents, userQueryKeys, userScopes } from '@/lib/api/realtime-events';
import { hashAuthToken, normalizeEmail } from '@/lib/auth/crypto';
import { materializeAuthMail } from '@/lib/auth/mail-delivery';
import { authenticateRequest } from '@/lib/auth/session';
import { requireSuperadmin } from '@/lib/auth/superadmin';
import { ADMIN_ACTIVATION_TOKEN_TTL_MS, adminListSnapshot, userAuditSnapshot } from '@/lib/platform/admins';
import { assertEmailAvailable, assertTenantRutAvailable } from '@/lib/platform/identity';
import { assertTenantVersion, loadTenantForCommand } from '@/lib/platform/queries';
import { writePlatformAuditLog } from '@/lib/platform/audit';
import { assertQuotaAvailable } from '@/lib/platform/quotas';

type RouteParams = { params: Promise<{ id: string }> };

export async function GET(request: NextRequest, { params }: RouteParams) {
  try {
    const principal = await authenticateRequest(request);
    requireSuperadmin(principal);
    const { id: tenantId } = await params;

    const tenant = await import('@/lib/prisma').then(({ prisma }) => prisma.tenant.findUnique({ where: { id: tenantId }, select: { primaryAdminId: true } }));
    if (!tenant) throw new ApiError(404, 'NOT_FOUND', 'Institucion no encontrada');

    const { prisma } = await import('@/lib/prisma');
    const admins = await prisma.usuario.findMany({
      where: { tenantId, rol: RolUsuario.ADMIN },
      orderBy: { createdAt: 'asc' },
    });
    const deliveries = await prisma.authMailDelivery.findMany({
      where: { recipient: { in: admins.map((a) => a.email) } },
      orderBy: { createdAt: 'desc' },
    });
    const usage = await prisma.usuario.count({ where: { tenantId, rol: RolUsuario.ADMIN, accountState: 'ACTIVE' } });
    const quota = await prisma.tenantQuota.findUnique({ where: { tenantId }, select: { maxAdmins: true } });

    const data = admins.map((admin) => {
      const delivery = deliveries.find((d) => d.recipient === admin.email);
      return {
        ...adminListSnapshot(admin, tenant.primaryAdminId),
        invitation: delivery
          ? { status: delivery.status, expiresAt: delivery.expiresAt.toISOString(), sentAt: delivery.sentAt?.toISOString() ?? null }
          : null,
      };
    });

    return jsonSuccess({
      admins: data,
      primaryAdminId: tenant.primaryAdminId,
      quota: { dimension: 'ADMINS', usage, limit: quota?.maxAdmins ?? null },
    });
  } catch (error) {
    return jsonError(toApiError(error));
  }
}

export async function POST(request: NextRequest, { params }: RouteParams) {
  try {
    const principal = await authenticateRequest(request);
    const superadmin = requireSuperadmin(principal);
    const { id: tenantId } = await params;

    const body = (await request.json()) as Record<string, unknown>;
    const expectedTenantVersion = body.expectedTenantVersion;
    if (typeof expectedTenantVersion !== 'number') {
      throw new ApiError(400, 'BAD_REQUEST', 'expectedTenantVersion es requerido');
    }
    const email = typeof body.email === 'string' ? normalizeEmail(body.email) : '';
    const nombre = typeof body.nombre === 'string' ? body.nombre.trim() : '';
    const apellido = typeof body.apellido === 'string' ? body.apellido.trim() : null;
    const rut = typeof body.rut === 'string' ? body.rut.trim() : '';
    const telefono = typeof body.telefono === 'string' ? body.telefono.trim() : '';
    if (!email || !nombre || !rut || !telefono) {
      throw new ApiError(400, 'BAD_REQUEST', 'Datos de administrador invalidos');
    }

    return withIdempotency({
      request,
      routeId: 'platform.tenant.admins.invite',
      principalKind: PrincipalKind.USER,
      principalId: superadmin.id,
      body: { tenantId, expectedTenantVersion, email, nombre, apellido, rut, telefono },
      execute: async (tx, context) => {
        const tenant = await loadTenantForCommand(tx, tenantId);
        assertTenantVersion(tenant, expectedTenantVersion);

        // Global email conflict must not reveal which institution already
        // holds it — assertEmailAvailable throws the generic
        // GLOBAL_IDENTITY_CONFLICT, never a tenant-specific message.
        await assertEmailAvailable(tx, email);
        await assertTenantRutAvailable(tx, tenantId, rut);

        await assertQuotaAvailable(tx, { tenantId, dimension: 'ADMINS', delta: 1 });

        const token = randomBytes(32).toString('hex');
        const expiresAt = new Date(Date.now() + ADMIN_ACTIVATION_TOKEN_TTL_MS);
        const user = await tx.usuario.create({
          data: {
            tenantId,
            email,
            nombre,
            apellido,
            rut,
            telefono,
            rol: RolUsuario.ADMIN,
            emailVerificado: false,
            activo: false,
            accountState: 'INVITED',
            creadoPor: superadmin.id,
            authCredential: {
              create: {
                passwordHash: null,
                activationTokenHash: hashAuthToken(token),
                activationExpiresAt: expiresAt,
              },
            },
          },
        });
        await materializeAuthMail(tx, {
          commandId: context.commandId,
          template: AuthMailTemplate.ACTIVATION,
          recipient: email,
          token,
          expiresAt,
          tenantId,
          recipientNombre: user.nombre,
          recipientRol: user.rol,
        });
        await emitDomainEvents(tx, tenantId, context, { kind: EventActorKind.USER, id: superadmin.id, role: superadmin.role }, [{
          aggregateType: AggregateType.USER, aggregateId: user.id, aggregateVersion: user.version,
          type: DomainEventType.UserChanged, changeKinds: ['created'],
          beforeScopes: [], afterScopes: userScopes(user),
          queryKeys: userQueryKeys(tenantId),
          payload: { userId: user.id, email: user.email, nombre: user.nombre, rol: user.rol, activo: user.activo },
        }]);
        await writePlatformAuditLog(tx, {
          tenantId,
          actorUserId: superadmin.id,
          commandId: context.commandId,
          action: 'platform.tenant.admins.invite',
          entityType: 'Usuario',
          entityId: user.id,
          beforeSnapshot: null,
          afterSnapshot: userAuditSnapshot(user),
        });
        return successOutcome(
          { id: user.id, email: user.email, nombre: user.nombre, accountState: user.accountState, version: user.version },
          context.meta,
          201,
        );
      },
    });
  } catch (error) {
    return jsonError(toApiError(error));
  }
}
