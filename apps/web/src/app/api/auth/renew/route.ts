import { NextRequest } from 'next/server';
import { RevocationReason } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { withIdempotency } from '@/lib/api/idempotency';
import { ApiError, jsonError, successOutcome, toApiError } from '@/lib/api/rest';
import {
  assertTenantAccessible,
  authenticateRequest,
  issueAccessSession,
  principalKind,
} from '@/lib/auth/session';

export async function POST(request: NextRequest) {
  try {
    // authenticateRequest already re-validates tenant status/epoch as of the
    // request, but re-checks here too: nothing must be able to mint a fresh,
    // longer-lived token from data staler than "right now". Solo este
    // endpoint habilita la ventana de gracia de CREDENCIAL DE SALA
    // (DESKTOP_RENEW_GRACE_SECONDS en session.ts): el resto de las rutas
    // sigue rechazando un token vencido sin excepción.
    const principal = await authenticateRequest(request, { bearerOnly: true, allowDesktopRenewGrace: true });
    // Si authenticateRequest aceptó un token ya vencido (solo posible para
    // DESKTOP_CREDENTIAL, dentro de la ventana), queda registrado para
    // auditoría/monitoreo sin guardar el token en sí.
    const renewedFromExpiredToken = principal.expiresAt.getTime() <= Date.now();
    const tenant = principal.tenantId
      ? await prisma.tenant.findUnique({
          where: { id: principal.tenantId },
          select: { status: true, accessEpoch: true },
        })
      : null;
    if (principal.tenantId) {
      assertTenantAccessible({ tokenTenantAccessEpoch: principal.tenantAccessEpoch, tenant });
    }
    let body: Record<string, unknown>;
    try {
      body = await request.json();
    } catch {
      throw new ApiError(400, 'BAD_REQUEST', 'JSON invalido');
    }
    return withIdempotency({
      request,
      routeId: 'auth.renew',
      principalKind: principalKind(principal),
      principalId: principal.id,
      body,
      execute: async (tx, context) => {
        if (Object.keys(body).length > 0) {
          throw new ApiError(400, 'BAD_REQUEST', 'El body de auth.renew debe ser {}');
        }
        const session = await issueAccessSession(
          principal.kind === 'USER'
            ? {
                kind: 'USER',
                id: principal.id,
                tenantId: principal.tenantId,
                tenantAccessEpoch: tenant?.accessEpoch ?? null,
                role: principal.role,
                authEpoch: principal.authEpoch,
                email: principal.email,
              }
            : {
                kind: 'DESKTOP_CREDENTIAL',
                id: principal.id,
                tenantId: principal.tenantId,
                tenantAccessEpoch: tenant!.accessEpoch,
                role: 'DESKTOP_CREDENTIAL',
                authEpoch: principal.authEpoch,
                username: principal.username,
              },
        );
        await tx.sessionRevocation.create({
          data: {
            sessionId: principal.sessionId,
            principalKind: principalKind(principal),
            principalId: principal.id,
            tenantId: principal.tenantId,
            authEpoch: principal.authEpoch,
            reason: RevocationReason.RENEW,
          },
        });
        // Registro explícito (sin el token) de cada renovación hecha con un
        // token ya vencido: solo puede pasar para CREDENCIAL DE SALA dentro
        // de la ventana de gracia, y es la señal a vigilar si se quiere
        // detectar uso de una sesión robada mucho después de su vencimiento.
        if (renewedFromExpiredToken && principal.kind === 'DESKTOP_CREDENTIAL') {
          await tx.auditLog.create({
            data: {
              tenantId: principal.tenantId,
              accion: 'AUTH_RENEW_EXPIRED_GRACE',
              entidad: 'CredencialDocente',
              entidadId: principal.id,
              usuarioId: principal.id,
              usuarioNombre: principal.username,
              usuarioTipo: 'DESKTOP_CREDENTIAL',
              descripcion: `Credencial ${principal.username} renovó sesión con token vencido dentro de la ventana de gracia`,
              metadata: {
                sessionId: principal.sessionId,
                tokenExpiredAt: principal.expiresAt.toISOString(),
              },
            },
          });
        }
        return successOutcome({ session }, context.meta);
      },
    });
  } catch (error) {
    return jsonError(toApiError(error));
  }
}
