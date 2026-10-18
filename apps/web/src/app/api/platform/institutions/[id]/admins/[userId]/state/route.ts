import { randomBytes } from 'crypto';
import { NextRequest } from 'next/server';
import { AuthMailStatus, AuthMailTemplate, EventActorKind, PrincipalKind, RevocationReason } from '@prisma/client';
import { withIdempotency } from '@/lib/api/idempotency';
import { ApiError, jsonError, successOutcome, toApiError } from '@/lib/api/rest';
import { AggregateType, DomainEventType, emitDomainEvents, userQueryKeys, userScopes } from '@/lib/api/realtime-events';
import { hashAuthToken } from '@/lib/auth/crypto';
import { materializeAuthMail } from '@/lib/auth/mail-delivery';
import { authenticateRequest } from '@/lib/auth/session';
import { requireSuperadmin } from '@/lib/auth/superadmin';
import {
  ADMIN_ACTIVATION_TOKEN_TTL_MS,
  assertUserVersion,
  loadTenantAdminForCommand,
  userAuditSnapshot,
  validateStateTarget,
} from '@/lib/platform/admins';
import { writePlatformAuditLog } from '@/lib/platform/audit';
import { assertQuotaAvailable } from '@/lib/platform/quotas';
import { requireReason } from '@/lib/platform/reason';

type RouteParams = { params: Promise<{ id: string; userId: string }> };

/**
 * `state:'ACTIVE'` in the request body means "reactivate": the caller never
 * chooses the persisted state directly when leaving DISABLED. If the account
 * was never verified, reactivation lands back in INVITED (with a fresh
 * activation token) rather than ACTIVE — matching how a freshly invited
 * admin behaves, since the person never proved control of the mailbox.
 */
export async function PATCH(request: NextRequest, { params }: RouteParams) {
  try {
    const principal = await authenticateRequest(request);
    const superadmin = requireSuperadmin(principal);
    const { id: tenantId, userId } = await params;

    const body = (await request.json()) as Record<string, unknown>;
    const expectedUserVersion = body.expectedUserVersion;
    if (typeof expectedUserVersion !== 'number') {
      throw new ApiError(400, 'BAD_REQUEST', 'expectedUserVersion es requerido');
    }
    const target = validateStateTarget(body.state);

    return withIdempotency({
      request,
      routeId: 'platform.tenant.admins.state',
      principalKind: PrincipalKind.USER,
      principalId: superadmin.id,
      body: { tenantId, userId, expectedUserVersion, target, reason: typeof body.reason === 'string' ? body.reason.trim() : null },
      execute: async (tx, context) => {
        const before = await loadTenantAdminForCommand(tx, tenantId, userId);
        assertUserVersion(before, expectedUserVersion);

        let updated;
        let changeKinds: string[] = ['updated'];

        if (before.accountState === 'ACTIVE' && target === 'DISABLED') {
          const reason = requireReason(body);
          const newEpoch = before.authEpoch + 1;
          updated = await tx.usuario.update({
            where: { id: before.id },
            data: { accountState: 'DISABLED', authEpoch: { increment: 1 }, version: { increment: 1 } },
          });
          await tx.principalRevocation.create({
            data: {
              principalKind: PrincipalKind.USER,
              principalId: updated.id,
              tenantId,
              authEpoch: newEpoch,
              reason: RevocationReason.INACTIVE,
            },
          });
          changeKinds = ['updated', 'authorization_changed'];
          await writeAudit(tx, tenantId, superadmin.id, context.commandId, before, updated, reason);
        } else if (before.accountState === 'INVITED' && target === 'DISABLED') {
          const reason = requireReason(body);
          updated = await tx.usuario.update({
            where: { id: before.id },
            data: { accountState: 'DISABLED', version: { increment: 1 } },
          });
          await tx.authCredential.update({
            where: { userId: before.id },
            data: { activationTokenHash: null, activationExpiresAt: null },
          });
          await tx.authMailDelivery.updateMany({
            where: {
              recipient: before.email,
              template: AuthMailTemplate.ACTIVATION,
              status: { in: [AuthMailStatus.PENDING, AuthMailStatus.PROCESSING, AuthMailStatus.SENT] },
            },
            data: { status: AuthMailStatus.EXPIRED },
          });
          await writeAudit(tx, tenantId, superadmin.id, context.commandId, before, updated, reason);
        } else if (before.accountState === 'DISABLED' && target === 'ACTIVE' && before.emailVerificado) {
          await assertQuotaAvailable(tx, { tenantId, dimension: 'ADMINS', delta: 1 });
          updated = await tx.usuario.update({
            where: { id: before.id },
            data: { accountState: 'ACTIVE', version: { increment: 1 } },
          });
          await writeAudit(tx, tenantId, superadmin.id, context.commandId, before, updated, null);
        } else if (before.accountState === 'DISABLED' && target === 'ACTIVE' && !before.emailVerificado) {
          await assertQuotaAvailable(tx, { tenantId, dimension: 'ADMINS', delta: 1 });
          updated = await tx.usuario.update({
            where: { id: before.id },
            data: { accountState: 'INVITED', version: { increment: 1 } },
          });
          const token = randomBytes(32).toString('hex');
          const expiresAt = new Date(Date.now() + ADMIN_ACTIVATION_TOKEN_TTL_MS);
          await tx.authCredential.update({
            where: { userId: before.id },
            data: { activationTokenHash: hashAuthToken(token), activationExpiresAt: expiresAt },
          });
          await materializeAuthMail(tx, {
            commandId: context.commandId,
            template: AuthMailTemplate.ACTIVATION,
            recipient: before.email,
            token,
            expiresAt,
            tenantId,
            recipientNombre: before.nombre,
            recipientRol: before.rol,
          });
          await writeAudit(tx, tenantId, superadmin.id, context.commandId, before, updated, null);
        } else {
          throw new ApiError(
            409,
            'TENANT_STATE_CONFLICT',
            `No se puede pasar de '${before.accountState}' a '${target}'`,
          );
        }

        await emitDomainEvents(tx, tenantId, context, { kind: EventActorKind.USER, id: superadmin.id, role: superadmin.role }, [{
          aggregateType: AggregateType.USER, aggregateId: updated.id, aggregateVersion: updated.version,
          type: DomainEventType.UserChanged, changeKinds,
          beforeScopes: userScopes(before), afterScopes: userScopes(updated),
          queryKeys: userQueryKeys(tenantId),
          payload: { userId: updated.id, accountState: updated.accountState },
        }]);

        return successOutcome(
          { id: updated.id, accountState: updated.accountState, version: updated.version, authEpoch: updated.authEpoch },
          context.meta,
        );
      },
    });
  } catch (error) {
    return jsonError(toApiError(error));
  }
}

async function writeAudit(
  tx: Parameters<typeof writePlatformAuditLog>[0],
  tenantId: string,
  actorUserId: string,
  commandId: string,
  before: Parameters<typeof userAuditSnapshot>[0],
  after: Parameters<typeof userAuditSnapshot>[0],
  reason: string | null,
) {
  await writePlatformAuditLog(tx, {
    tenantId,
    actorUserId,
    commandId,
    action: 'platform.tenant.admins.state',
    entityType: 'Usuario',
    entityId: after.id,
    reason,
    beforeSnapshot: userAuditSnapshot(before),
    afterSnapshot: userAuditSnapshot(after),
  });
}
