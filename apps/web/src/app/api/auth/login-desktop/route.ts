import { NextRequest } from 'next/server';
import { PrincipalKind } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { withIdempotency } from '@/lib/api/idempotency';
import { ApiError, jsonError, successOutcome } from '@/lib/api/rest';
import { desktopCredentialView } from '@/lib/auth/desktop-credential';
import { verifyPassword } from '@/lib/auth/password';
import { issueAccessSession } from '@/lib/auth/session';

export async function POST(request: NextRequest) {
  let body: { username?: string; password?: string };
  try {
    body = await request.json();
  } catch {
    return jsonError(new ApiError(400, 'BAD_REQUEST', 'JSON invalido'));
  }
  if (!body.username || !body.password) {
    return jsonError(new ApiError(400, 'BAD_REQUEST', 'Usuario y contrasena son requeridos'));
  }

  const username = body.username.trim();
  const credential = await prisma.credencialDocente.findUnique({
    where: { username },
  });
  const valid = Boolean(
    credential && (await verifyPassword(body.password, credential.passwordHash)),
  );
  if (!credential || !valid) {
    return jsonError(new ApiError(401, 'AUTH_REQUIRED', 'Credenciales incorrectas'));
  }
  const tenant = await prisma.tenant.findUnique({
    where: { id: credential.tenantId },
    select: { slug: true, status: true, accessEpoch: true },
  });
  if (!credential.activo || tenant?.status !== 'ACTIVE') {
    return jsonError(new ApiError(401, 'PRINCIPAL_INACTIVE', 'Credenciales incorrectas'));
  }

  return withIdempotency({
    request,
    routeId: 'auth.desktopLogin',
    principalKind: PrincipalKind.ANONYMOUS,
    principalId: credential.id,
    body: { username, password: body.password },
    execute: async (_tx, context) => {
      const session = await issueAccessSession({
        kind: 'DESKTOP_CREDENTIAL',
        id: credential.id,
        tenantId: credential.tenantId,
        tenantAccessEpoch: tenant.accessEpoch,
        role: 'DESKTOP_CREDENTIAL',
        authEpoch: credential.authEpoch,
        username: credential.username,
      });
      return successOutcome(
        {
          session,
          tenantSlug: tenant.slug,
          role: 'DESKTOP_CREDENTIAL',
          credential: await desktopCredentialView(_tx, credential.tenantId, credential.id),
        },
        context.meta,
      );
    },
  });
}
