import { PrincipalKind, PushDeviceState } from '@prisma/client';
import { NextRequest } from 'next/server';
import { withIdempotency } from '@/lib/api/idempotency';
import { ApiError, jsonError, successOutcome, toApiError } from '@/lib/api/rest';
import { assertSnapshot, encryptPushToken, parseExpected, requireActiveSupport, tokenFingerprint, validateInstallationId, validateToken } from '@/lib/api/push-device';
import { authenticateRequest } from '@/lib/auth/session';

export async function PUT(request: NextRequest, { params }: { params: { installationId: string } }) {
  try {
    const principal = await authenticateRequest(request); requireActiveSupport(principal);
    const installationId = validateInstallationId(params.installationId); const body = await request.json() as Record<string, unknown>; const expected = parseExpected(body); const token = validateToken(body.token); const encrypted = encryptPushToken(token); const fingerprint = tokenFingerprint(token);
    return withIdempotency({ request, routeId: 'push.rotateToken', principalKind: PrincipalKind.USER, principalId: principal.id, body,
      execute: async (tx, context) => {
        const current = await tx.pushDevice.findFirst({ where: { installationId }, orderBy: { generation: 'desc' } });
        if (!current || current.tenantId !== principal.tenantId || current.expectedUserId !== principal.id || current.state !== PushDeviceState.ACTIVE) throw new ApiError(404, 'NOT_FOUND', 'Dispositivo no encontrado');
        assertSnapshot(current, expected);
        const duplicate = await tx.pushDevice.findUnique({ where: { tokenFingerprint: fingerprint } });
        if (duplicate && duplicate.id !== current.id) {
          if (duplicate.expectedUserId !== principal.id && duplicate.state === PushDeviceState.ACTIVE) throw new ApiError(409, 'TOKEN_OWNED', 'El token ya pertenece a otro usuario');
          await tx.pushDevice.update({ where: { id: duplicate.id }, data: { state: PushDeviceState.REVOKED, revokedAt: new Date(), tokenFingerprint: `revoked:${duplicate.id}:${fingerprint}`, rowVersion: { increment: 1 } } });
        }
        const updated = await tx.pushDevice.update({ where: { id: current.id }, data: { tokenCiphertext: encrypted.ciphertext, tokenFingerprint: fingerprint, keyGeneration: encrypted.keyGeneration, rowVersion: { increment: 1 } } });
        return successOutcome({ deviceId: updated.id, installationId, generation: updated.generation, rowVersion: updated.rowVersion, leaseExpiresAt: updated.leaseExpiresAt, keyGeneration: updated.keyGeneration }, context.meta);
      } });
  } catch (error) { return jsonError(toApiError(error)); }
}
