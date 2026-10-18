import { randomBytes } from 'crypto';
import { NextRequest } from 'next/server';
import { AuthMailTemplate, PrincipalKind } from '@prisma/client';
import { withIdempotency } from '@/lib/api/idempotency';
import { ApiError, jsonError, successOutcome, toApiError } from '@/lib/api/rest';
import { hashAuthToken } from '@/lib/auth/crypto';
import { materializeAuthMail } from '@/lib/auth/mail-delivery';
import { authenticateRequest } from '@/lib/auth/session';
import { requireSuperadmin } from '@/lib/auth/superadmin';
import { ADMIN_ACTIVATION_TOKEN_TTL_MS, loadTenantAdminForCommand, userAuditSnapshot } from '@/lib/platform/admins';
import { writePlatformAuditLog } from '@/lib/platform/audit';

type RouteParams = { params: Promise<{ id: string; userId: string }> };

/**
 * Rotates the pending activation token for an already-invited admin —
 * including one whose original token already expired. Never creates a new
 * Usuario row and never consumes a second ADMINS quota slot (the admin was
 * already counted at invite time).
 */
export async function POST(request: NextRequest, { params }: RouteParams) {
  try {
    const principal = await authenticateRequest(request);
    const superadmin = requireSuperadmin(principal);
    const { id: tenantId, userId } = await params;

    return withIdempotency({
      request,
      routeId: 'platform.tenant.admins.resend',
      principalKind: PrincipalKind.USER,
      principalId: superadmin.id,
      body: { tenantId, userId },
      execute: async (tx, context) => {
        const before = await loadTenantAdminForCommand(tx, tenantId, userId);
        if (before.accountState !== 'INVITED') {
          throw new ApiError(
            409,
            'TENANT_STATE_CONFLICT',
            'Solo se puede reenviar la invitacion a un administrador en estado INVITED',
          );
        }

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
        await writePlatformAuditLog(tx, {
          tenantId,
          actorUserId: superadmin.id,
          commandId: context.commandId,
          action: 'platform.tenant.admins.resend',
          entityType: 'Usuario',
          entityId: before.id,
          beforeSnapshot: userAuditSnapshot(before),
          afterSnapshot: userAuditSnapshot(before),
        });
        return successOutcome(
          { id: before.id, email: before.email, accountState: before.accountState, version: before.version },
          context.meta,
        );
      },
    });
  } catch (error) {
    return jsonError(toApiError(error));
  }
}
