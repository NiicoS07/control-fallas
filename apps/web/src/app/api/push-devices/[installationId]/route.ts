import { DeliveryStatus, PrincipalKind, PushDeviceState, RolUsuario } from '@prisma/client';
import { NextRequest } from 'next/server';
import { withIdempotency } from '@/lib/api/idempotency';
import { ApiError, emptyOutcome, jsonError, toApiError } from '@/lib/api/rest';
import { assertSnapshot, parseExpected, validateInstallationId } from '@/lib/api/push-device';
import { authenticateRequest } from '@/lib/auth/session';

export async function DELETE(request: NextRequest, { params }: { params: { installationId: string } }) {
  try {
    const principal = await authenticateRequest(request);
    if (principal.kind !== 'USER') throw new ApiError(403, 'FORBIDDEN', 'Operacion reservada a usuarios de soporte o administracion');
    const installationId = validateInstallationId(params.installationId); const body = await request.json() as Record<string, unknown>; const expected = parseExpected(body);
    return withIdempotency({ request, routeId: 'push.revoke', principalKind: PrincipalKind.USER, principalId: principal.id, body,
      execute: async (tx) => {
        const current = await tx.pushDevice.findFirst({ where: { installationId }, orderBy: { generation: 'desc' } });
        const admin = principal.kind === 'USER' && principal.role === RolUsuario.ADMIN;
        if (!current || current.tenantId !== principal.tenantId || (!admin && current.expectedUserId !== principal.id)) throw new ApiError(404, 'NOT_FOUND', 'Dispositivo no encontrado');
        assertSnapshot(current, expected);
        if (current.state === PushDeviceState.ACTIVE) await tx.pushDevice.update({ where: { id: current.id }, data: { state: PushDeviceState.REVOKED, revokedAt: new Date(), rowVersion: { increment: 1 } } });
        await tx.eventDelivery.updateMany({ where: { pushDeviceId: current.id, status: DeliveryStatus.PENDING }, data: { status: DeliveryStatus.FAILED, expiresAt: new Date(), lastError: 'PUSH_DEVICE_REVOKED' } });
        return emptyOutcome();
      } });
  } catch (error) { return jsonError(toApiError(error)); }
}
