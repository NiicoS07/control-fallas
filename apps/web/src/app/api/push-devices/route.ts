import { PrincipalKind, PushDeviceState } from '@prisma/client';
import { NextRequest } from 'next/server';
import { withIdempotency } from '@/lib/api/idempotency';
import { ApiError, jsonError, successOutcome, toApiError } from '@/lib/api/rest';
import { activeDeviceData, assertSnapshot, encryptPushToken, parseExpected, requireActiveSupport, tokenFingerprint, validateInstallationId, validateToken } from '@/lib/api/push-device';
import { authenticateRequest } from '@/lib/auth/session';

export async function POST(request: NextRequest) {
  try {
    const principal = await authenticateRequest(request);
    requireActiveSupport(principal);
    const body = (await request.json()) as Record<string, unknown>;
    const installationId = validateInstallationId(body.installationId);
    const token = validateToken(body.token);
    const platform = body.platform;
    const appVersion = body.appVersion;
    if ((platform !== 'android' && platform !== 'ios') || typeof appVersion !== 'string' || !appVersion || appVersion.length > 32) {
      throw new ApiError(400, 'BAD_REQUEST', 'platform o appVersion invalido');
    }
    const expected = parseExpected(body, true);
    if ((expected.generation === null) !== (expected.rowVersion === null)) throw new ApiError(400, 'BAD_REQUEST', 'Las versiones ausentes deben ser null/null');
    const encrypted = encryptPushToken(token);
    const fingerprint = tokenFingerprint(token);
    return withIdempotency({
      request, routeId: 'push.register', principalKind: PrincipalKind.USER, principalId: principal.id, body,
      execute: async (tx, context) => {
        const current = await tx.pushDevice.findFirst({ where: { installationId }, orderBy: { generation: 'desc' } });
        if (!current) {
          if (expected.generation !== null) throw new ApiError(409, 'DEVICE_VERSION_CONFLICT', 'El dispositivo no existe');
          const duplicate = await tx.pushDevice.findUnique({ where: { tokenFingerprint: fingerprint } });
          if (duplicate && duplicate.expectedUserId !== principal.id && duplicate.state === PushDeviceState.ACTIVE) {
            throw new ApiError(409, 'TOKEN_OWNED', 'El token ya pertenece a otro usuario');
          }
          if (duplicate) await tx.pushDevice.update({ where: { id: duplicate.id }, data: { state: PushDeviceState.REVOKED, revokedAt: new Date(), tokenFingerprint: `revoked:${duplicate.id}:${fingerprint}`, rowVersion: { increment: 1 } } });
          const created = await tx.pushDevice.create({ data: {
            tenantId: principal.tenantId!, installationId, expectedUserId: principal.id, platform, appVersion,
            tokenCiphertext: encrypted.ciphertext, tokenFingerprint: fingerprint, keyGeneration: encrypted.keyGeneration,
            ...activeDeviceData(),
          } });
          return successOutcome({ deviceId: created.id, installationId, generation: created.generation, rowVersion: created.rowVersion, leaseExpiresAt: created.leaseExpiresAt, keyGeneration: created.keyGeneration }, context.meta, 201);
        }
        if (expected.generation === null) throw new ApiError(409, 'DEVICE_VERSION_CONFLICT', 'El dispositivo ya existe');
        assertSnapshot(current, expected);
        if (current.tenantId !== principal.tenantId || (current.expectedUserId !== principal.id && current.state === PushDeviceState.ACTIVE)) {
          throw new ApiError(403, 'FORBIDDEN', 'La instalacion pertenece a otro usuario');
        }
        const duplicate = await tx.pushDevice.findUnique({ where: { tokenFingerprint: fingerprint } });
        if (duplicate && duplicate.id !== current.id) {
          if (duplicate.expectedUserId !== principal.id && duplicate.state === PushDeviceState.ACTIVE) throw new ApiError(409, 'TOKEN_OWNED', 'El token ya pertenece a otro usuario');
          await tx.pushDevice.update({ where: { id: duplicate.id }, data: { state: PushDeviceState.REVOKED, revokedAt: new Date(), tokenFingerprint: `revoked:${duplicate.id}:${fingerprint}`, rowVersion: { increment: 1 } } });
        }
        const generation = current.state === PushDeviceState.ACTIVE ? current.generation : current.generation + 1;
        const updated = await tx.pushDevice.update({ where: { id: current.id }, data: {
          expectedUserId: principal.id, platform, appVersion, tokenCiphertext: encrypted.ciphertext, tokenFingerprint: fingerprint, keyGeneration: encrypted.keyGeneration,
          generation, rowVersion: { increment: 1 }, ...activeDeviceData(),
        } });
        return successOutcome({ deviceId: updated.id, installationId, generation: updated.generation, rowVersion: updated.rowVersion, leaseExpiresAt: updated.leaseExpiresAt, keyGeneration: updated.keyGeneration }, context.meta);
      },
    });
  } catch (error) { return jsonError(toApiError(error)); }
}
