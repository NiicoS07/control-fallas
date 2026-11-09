import { NextRequest } from 'next/server';
import { Prisma, PrincipalKind, RevocationReason } from '@prisma/client';
import { withIdempotency } from '@/lib/api/idempotency';
import { ApiError, jsonError, successOutcome, toApiError } from '@/lib/api/rest';
import {
  AggregateType, DomainEventType, actorFromPrincipal, credentialActivationQueryKeys, credentialScopes, emitDomainEvents,
} from '@/lib/api/realtime-events';
import { authorize } from '@/lib/auth/authorize';
import { hashPassword } from '@/lib/auth/password';
import { authenticateRequest } from '@/lib/auth/session';
import { prisma } from '@/lib/prisma';

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> | { id: string } }) {
  try {
    const principal = await authenticateRequest(request);
    const { id } = await params;
    const body = await request.json() as Record<string, unknown>;
    const fields = Object.keys(body);
    if (!fields.length || fields.some(key => !['activo', 'password', 'laboratorioId'].includes(key)) ||
      ('activo' in body && typeof body.activo !== 'boolean') ||
      ('password' in body && (typeof body.password !== 'string' || !body.password)) ||
      ('laboratorioId' in body && body.laboratorioId !== null && (!Number.isSafeInteger(body.laboratorioId) || Number(body.laboratorioId) <= 0))) {
      throw new ApiError(400, 'BAD_REQUEST', 'Indica activo, password o laboratorioId validos');
    }
    const credential = await prisma.credencialDocente.findUnique({ where: { id } });
    if (!credential) throw new ApiError(404, 'NOT_FOUND', 'Credencial no encontrada');
    authorize(principal, 'ADMIN', credential);
    const passwordHash = typeof body.password === 'string' ? await hashPassword(body.password) : undefined;
    return await withIdempotency({
      request, routeId: 'credential.setActive', principalKind: PrincipalKind.USER, principalId: principal.id, body,
      execute: async (tx, context) => {
        const current = await tx.credencialDocente.findUniqueOrThrow({ where: { tenantId_id: { tenantId: credential.tenantId, id } } });
        const laboratorioId = 'laboratorioId' in body ? body.laboratorioId as number | null : current.laboratorioId;
        const activo = typeof body.activo === 'boolean' ? body.activo : current.activo;
        let descripcion = current.descripcion;
        if (laboratorioId !== null && laboratorioId !== current.laboratorioId) {
          // Same lock order as the projection triggers. A credential may move
          // only through an explicit administrative assignment.
          await tx.$queryRaw`SELECT id FROM "Laboratorio" WHERE "tenantId" = ${current.tenantId} AND id = ${laboratorioId} FOR UPDATE`;
          const lab = await tx.laboratorio.findUnique({ where: { tenantId_id: { tenantId: current.tenantId, id: laboratorioId } } });
          if (!lab) throw new ApiError(404, 'NOT_FOUND', 'Laboratorio no encontrado');
          if (await tx.credencialDocente.findFirst({ where: { tenantId: current.tenantId, laboratorioId, id: { not: id } } })) {
            throw new ApiError(409, 'CONFLICT', 'El laboratorio ya tiene una credencial');
          }
          descripcion = lab.nombre;
        }
        const changed = activo !== current.activo || laboratorioId !== current.laboratorioId || passwordHash !== undefined;
        if (!changed) return successOutcome({ id, activo, laboratorioId, authEpoch: current.authEpoch }, context.meta);
        const cas = await tx.credencialDocente.updateMany({
          where: { tenantId: current.tenantId, id, version: current.version },
          data: { activo, laboratorioId, descripcion, ...(passwordHash ? { passwordHash } : {}),
            ...(laboratorioId !== null ? { revisionAsignacion: null } : {}),
            authEpoch: { increment: 1 }, version: { increment: 1 } },
        });
        if (cas.count !== 1) throw new ApiError(409, 'CONFLICT', 'La credencial fue modificada por otra operacion, reintente');
        const updated = await tx.credencialDocente.findUniqueOrThrow({ where: { id } });
        await tx.principalRevocation.create({ data: {
          principalKind: PrincipalKind.DESKTOP_CREDENTIAL, principalId: id, tenantId: updated.tenantId, authEpoch: updated.authEpoch,
          reason: passwordHash ? RevocationReason.PASSWORD_CHANGED : !activo ? RevocationReason.INACTIVE : RevocationReason.RESET,
        } });
        await emitDomainEvents(tx, updated.tenantId, context, actorFromPrincipal(principal), [{
          aggregateType: AggregateType.CREDENTIAL, aggregateId: id, aggregateVersion: updated.version,
          type: DomainEventType.CredentialChanged, changeKinds: ['authorization_changed'],
          beforeScopes: credentialScopes(current), afterScopes: credentialScopes(updated),
          queryKeys: credentialActivationQueryKeys(updated.tenantId, id),
          payload: { credentialId: id, activo, laboratorioId },
        }]);
        return successOutcome({ id, activo, laboratorioId, authEpoch: updated.authEpoch }, context.meta);
      },
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      return jsonError(new ApiError(409, 'CONFLICT', 'El laboratorio ya tiene una credencial'));
    }
    return jsonError(toApiError(error));
  }
}
