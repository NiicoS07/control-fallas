import { PrincipalKind, PushDeviceState } from '@prisma/client';
import { NextRequest } from 'next/server';
import { withIdempotency } from '@/lib/api/idempotency';
import { ApiError, jsonError, successOutcome, toApiError } from '@/lib/api/rest';
import { activeDeviceData, assertSnapshot, parseExpected, requireActiveSupport, validateInstallationId } from '@/lib/api/push-device';
import { authenticateRequest } from '@/lib/auth/session';

export async function PUT(request: NextRequest, { params }: { params: { installationId: string } }) {
  try {
    const principal = await authenticateRequest(request); requireActiveSupport(principal);
    const installationId = validateInstallationId(params.installationId); const body = await request.json() as Record<string, unknown>; const expected = parseExpected(body);
    return withIdempotency({ request, routeId: 'push.renew', principalKind: PrincipalKind.USER, principalId: principal.id, body,
      execute: async (tx, context) => {
        const current = await tx.pushDevice.findFirst({ where: { installationId }, orderBy: { generation: 'desc' } });
        if (!current || current.tenantId !== principal.tenantId || current.expectedUserId !== principal.id || current.state !== PushDeviceState.ACTIVE) throw new ApiError(404, 'NOT_FOUND', 'Dispositivo no encontrado');
        assertSnapshot(current, expected);
        const updated = await tx.pushDevice.update({ where: { id: current.id }, data: { rowVersion: { increment: 1 }, ...activeDeviceData() } });
        return successOutcome({ deviceId: updated.id, installationId, generation: updated.generation, rowVersion: updated.rowVersion, leaseExpiresAt: updated.leaseExpiresAt, keyGeneration: updated.keyGeneration }, context.meta);
      } });
  } catch (error) { return jsonError(toApiError(error)); }
}
