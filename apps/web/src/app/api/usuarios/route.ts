import { randomBytes } from 'crypto';
import { NextRequest } from 'next/server';
import { AuthMailTemplate, PrincipalKind, RolUsuario } from '@prisma/client';
import { withIdempotency } from '@/lib/api/idempotency';
import { ApiError, jsonError, jsonSuccess, successOutcome, toApiError } from '@/lib/api/rest';
import {
  AggregateType, DomainEventType, actorFromPrincipal, emitDomainEvents, userQueryKeys, userScopes,
} from '@/lib/api/realtime-events';
import { authorize, requireTenant } from '@/lib/auth/authorize';
import { hashAuthToken, normalizeEmail } from '@/lib/auth/crypto';
import { materializeAuthMail } from '@/lib/auth/mail-delivery';
import { authenticateRequest } from '@/lib/auth/session';
import { assertQuotaAvailable } from '@/lib/platform/quotas';
import { prisma } from '@/lib/prisma';

export async function GET(request: NextRequest) {
  try {
    const principal = await authenticateRequest(request);
    const tenantId = requireTenant(principal);
    authorize(principal, 'ADMIN', { tenantId });
    const users = await prisma.usuario.findMany({
      where: { tenantId },
      select: {
        id: true,
        email: true,
        nombre: true,
        apellido: true,
        rut: true,
        telefono: true,
        rol: true,
        activo: true,
        emailVerificado: true,
        ultimoAcceso: true,
        createdAt: true,
      },
      orderBy: { createdAt: 'desc' },
    });
    return jsonSuccess(users);
  } catch (error) {
    return jsonError(toApiError(error));
  }
}

export async function POST(request: NextRequest) {
  try {
    const principal = await authenticateRequest(request);
    const tenantId = requireTenant(principal);
    authorize(principal, 'ADMIN', { tenantId });

    const body = (await request.json()) as Record<string, unknown>;
    if ('tenantId' in body || 'tenantSlug' in body) {
      throw new ApiError(400, 'BAD_REQUEST', 'El tenant se deriva de la sesion');
    }
    const email = typeof body.email === 'string' ? normalizeEmail(body.email) : '';
    const nombre = typeof body.nombre === 'string' ? body.nombre.trim() : '';
    const apellido = typeof body.apellido === 'string' ? body.apellido.trim() : null;
    const rut = typeof body.rut === 'string' ? body.rut.trim() : '';
    const telefono = typeof body.telefono === 'string' ? body.telefono.trim() : '';
    const rol = body.rol;
    if (!email || !nombre || !rut || !telefono || (rol !== RolUsuario.ADMIN && rol !== RolUsuario.SOPORTE_TECNICO)) {
      throw new ApiError(400, 'BAD_REQUEST', 'Datos de usuario invalidos');
    }

    return withIdempotency({
      request,
      routeId: 'user.create',
      principalKind: PrincipalKind.USER,
      principalId: principal.id,
      body: { email, nombre, apellido, rut, telefono, rol },
      execute: async (tx, context) => {
        if (await tx.usuario.findUnique({ where: { email }, select: { id: true } })) {
          throw new ApiError(409, 'CONFLICT', 'Ya existe un usuario con este email');
        }
        if (
          await tx.usuario.findUnique({
            where: { tenantId_rut: { tenantId: tenantId, rut } },
            select: { id: true },
          })
        ) {
          throw new ApiError(409, 'CONFLICT', 'Ya existe un usuario con este RUT');
        }

        await assertQuotaAvailable(tx, {
          tenantId,
          dimension: rol === RolUsuario.ADMIN ? 'ADMINS' : 'SUPPORT_USERS',
          delta: 1,
        });

        const token = randomBytes(32).toString('hex');
        const expiresAt = new Date(Date.now() + 48 * 60 * 60 * 1000);
        const user = await tx.usuario.create({
          data: {
            tenantId: tenantId,
            email,
            nombre,
            apellido: apellido || null,
            rut,
            telefono,
            rol,
            emailVerificado: false,
            activo: false,
            creadoPor: principal.id,
            authCredential: {
              create: {
                passwordHash: null,
                activationTokenHash: hashAuthToken(token),
                activationExpiresAt: expiresAt,
              },
            },
          },
        });
        await materializeAuthMail(tx, {
          commandId: context.commandId,
          template: AuthMailTemplate.ACTIVATION,
          recipient: email,
          token,
          expiresAt,
          tenantId,
          recipientNombre: user.nombre,
          recipientRol: user.rol,
        });
        await emitDomainEvents(tx, tenantId, context, actorFromPrincipal(principal), [{
          aggregateType: AggregateType.USER, aggregateId: user.id, aggregateVersion: user.version,
          type: DomainEventType.UserChanged, changeKinds: ['created'],
          beforeScopes: [], afterScopes: userScopes(user),
          queryKeys: userQueryKeys(tenantId),
          payload: { userId: user.id, email: user.email, nombre: user.nombre, rol: user.rol, activo: user.activo },
        }]);
        return successOutcome(
          { userId: user.id, email: user.email, nombre: user.nombre, role: user.rol, resource: { id: user.id } },
          context.meta,
          201,
        );
      },
    });
  } catch (error) {
    return jsonError(toApiError(error));
  }
}
