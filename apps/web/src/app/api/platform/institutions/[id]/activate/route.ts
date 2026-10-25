import { randomBytes } from 'crypto';
import { NextRequest } from 'next/server';
import { AuthMailTemplate, PrincipalKind, RolUsuario, TenantStatus } from '@prisma/client';
import { cloneTenantCatalog, DEFAULT_TENANT_ID } from '@control-fallas/realtime-server';
import { withIdempotency } from '@/lib/api/idempotency';
import { ApiError, jsonError, successOutcome, toApiError } from '@/lib/api/rest';
import { authenticateRequest } from '@/lib/auth/session';
import { hashAuthToken } from '@/lib/auth/crypto';
import { materializeAuthMail } from '@/lib/auth/mail-delivery';
import { requireSuperadmin } from '@/lib/auth/superadmin';
import { assertEmailAvailable, assertTenantRutAvailable } from '@/lib/platform/identity';
import { assertTenantVersion, loadTenantForCommand } from '@/lib/platform/queries';
import { tenantSnapshot, writePlatformAuditLog } from '@/lib/platform/audit';
import { checkActivationReadiness } from '@/lib/platform/readiness';
import { assertValidTransition } from '@/lib/platform/state-machine';

type RouteParams = { params: Promise<{ id: string }> };

const ACTIVATION_TOKEN_TTL_MS = 48 * 60 * 60 * 1000;

export async function POST(request: NextRequest, { params }: RouteParams) {
  try {
    const principal = await authenticateRequest(request);
    const superadmin = requireSuperadmin(principal);
    const { id } = await params;

    const body = (await request.json()) as Record<string, unknown>;
    const expectedTenantVersion = body.expectedTenantVersion;
    if (typeof expectedTenantVersion !== 'number') {
      throw new ApiError(400, 'BAD_REQUEST', 'expectedTenantVersion es requerido');
    }

    return withIdempotency({
      request,
      routeId: 'platform.tenant.activate',
      principalKind: PrincipalKind.USER,
      principalId: superadmin.id,
      body: { id, expectedTenantVersion },
      // cloneTenantCatalog clona el catalogo base fila por fila (necesita el
      // id generado de cada fila para remapear FKs en la siguiente, no puede
      // usar createMany) -- con un catalogo de tamano moderado puede acercarse
      // o superar el timeout de transaccion por defecto sin que haya ninguna
      // contencion real. Mas tiempo, y un P2028 aqui es "esta operacion
      // necesita mas tiempo", no "reintenta": reintentarlo solo repetiria el
      // mismo trabajo lento desde cero (revisión fría del ticket
      // deadlock-crear-ticket, hallazgo #1).
      retryPolicy: { txTimeoutMs: 30_000, wallClockBudgetMs: 35_000, retryOnTxTimeout: false },
      execute: async (tx, context) => {
        // 1. Lock tenant, validate PREPARATION + version + readiness.
        const before = await loadTenantForCommand(tx, id);
        assertValidTransition('activate', before.status);
        assertTenantVersion(before, expectedTenantVersion);

        const readiness = await checkActivationReadiness(tx, id);
        if (!readiness.ready) {
          throw new ApiError(409, 'TENANT_NOT_READY', 'Faltan requisitos para activar la institucion', { missing: readiness.missing });
        }
        const onboarding = await tx.tenantOnboarding.findUniqueOrThrow({ where: { tenantId: id } });

        // 2. Final-authority revalidation of global email / tenant-scoped RUT.
        await assertEmailAvailable(tx, onboarding.email);
        await assertTenantRutAvailable(tx, id, onboarding.rut);

        // 3. Clone base catalog once.
        if (!before.provisionedAt) {
          await cloneTenantCatalog(tx, DEFAULT_TENANT_ID, id);
        }

        // 4. Create INVITED admin + credential + durable activation mail.
        const token = randomBytes(32).toString('hex');
        const tokenExpiresAt = new Date(Date.now() + ACTIVATION_TOKEN_TTL_MS);
        const admin = await tx.usuario.create({
          data: {
            tenantId: id,
            email: onboarding.email,
            nombre: onboarding.nombre,
            apellido: onboarding.apellido,
            rut: onboarding.rut,
            telefono: onboarding.telefono,
            rol: RolUsuario.ADMIN,
            accountState: 'INVITED',
            emailVerificado: false,
            activo: false,
            creadoPor: superadmin.id,
            authCredential: {
              create: {
                passwordHash: null,
                activationTokenHash: hashAuthToken(token),
                activationExpiresAt: tokenExpiresAt,
              },
            },
          },
        });
        await materializeAuthMail(tx, {
          commandId: context.commandId,
          template: AuthMailTemplate.ACTIVATION,
          recipient: admin.email,
          token,
          expiresAt: tokenExpiresAt,
          tenantId: id,
          recipientNombre: admin.nombre,
          recipientRol: admin.rol,
        });

        // 5. Designate primary admin, drop onboarding staging, flip to ACTIVE.
        await tx.tenantOnboarding.delete({ where: { tenantId: id } });
        const now = new Date();
        const activated = await tx.tenant.update({
          where: { id },
          data: {
            status: TenantStatus.ACTIVE,
            primaryAdminId: admin.id,
            provisionedAt: before.provisionedAt ?? now,
            firstActivatedAt: before.firstActivatedAt ?? now,
            statusChangedAt: now,
            version: { increment: 1 },
          },
        });

        // 6. Audit + commit.
        await writePlatformAuditLog(tx, {
          tenantId: id,
          actorUserId: superadmin.id,
          commandId: context.commandId,
          action: 'platform.tenant.activate',
          entityType: 'Tenant',
          entityId: id,
          beforeSnapshot: tenantSnapshot(before),
          afterSnapshot: tenantSnapshot(activated),
          metadata: { primaryAdminId: admin.id, primaryAdminEmail: admin.email },
        });

        return successOutcome(
          {
            id: activated.id,
            status: activated.status,
            version: activated.version,
            primaryAdminId: admin.id,
            primaryAdminState: 'INVITED',
          },
          context.meta,
        );
      },
    });
  } catch (error) {
    return jsonError(toApiError(error));
  }
}
