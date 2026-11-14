import { NextRequest } from 'next/server';
import { PrincipalKind, RolUsuario } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { withIdempotency } from '@/lib/api/idempotency';
import { ApiError, jsonError, successOutcome } from '@/lib/api/rest';
import { normalizeEmail } from '@/lib/auth/crypto';
import { verifyPassword } from '@/lib/auth/password';
import { issueAccessSession } from '@/lib/auth/session';
import { registerSessionResponseBestEffort } from '@/lib/auth/user-sessions';

export async function POST(request: NextRequest) {
  let body: { email?: string; password?: string };
  try {
    body = await request.json();
  } catch {
    return jsonError(new ApiError(400, 'BAD_REQUEST', 'JSON invalido'));
  }

  if (!body.email || !body.password) {
    return jsonError(new ApiError(400, 'BAD_REQUEST', 'Email y contrasena son requeridos'));
  }

  // Login resolves the globally unique identity and verifies the secret before
  // deriving tenant or consulting idempotency state.
  const email = normalizeEmail(body.email);
  const user = await prisma.usuario.findUnique({
    where: { email },
    include: { authCredential: true },
  });
  const valid = Boolean(
    user?.authCredential?.passwordHash &&
      (await verifyPassword(body.password, user.authCredential.passwordHash)),
  );
  if (!user || !valid || user.rol !== RolUsuario.SOPORTE_TECNICO) {
    return jsonError(new ApiError(401, 'AUTH_REQUIRED', 'Credenciales incorrectas'));
  }
  const tenant = user.tenantId
    ? await prisma.tenant.findUnique({ where: { id: user.tenantId }, select: { slug: true, status: true, accessEpoch: true } })
    : null;
  if (user.accountState !== 'ACTIVE' || !user.emailVerificado || tenant?.status !== 'ACTIVE') {
    return jsonError(new ApiError(401, 'PRINCIPAL_INACTIVE', 'Credenciales incorrectas'));
  }

  const response = await withIdempotency({
    request,
    routeId: 'auth.mobileLogin',
    principalKind: PrincipalKind.ANONYMOUS,
    principalId: user.id,
    body: { email, password: body.password },
    execute: async (tx, context) => {
      const session = await issueAccessSession({
        kind: 'USER',
        id: user.id,
        tenantId: user.tenantId,
        tenantAccessEpoch: tenant.accessEpoch,
        role: user.rol,
        authEpoch: user.authEpoch,
        email: user.email,
      });
      await tx.usuario.update({ where: { id: user.id }, data: { ultimoAcceso: new Date() } });
      return successOutcome(
        {
          session,
          tenantSlug: tenant.slug,
          role: user.rol,
          user: { email: user.email, nombre: user.nombre, apellido: user.apellido },
        },
        context.meta,
      );
    },
  });
  await registerSessionResponseBestEffort({
    response,
    principalId: user.id,
    tenantId: user.tenantId,
    userAgent: request.headers.get('user-agent'),
  });
  return response;
}
