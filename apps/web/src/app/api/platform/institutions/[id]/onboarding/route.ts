import { NextRequest } from 'next/server';
import { PrincipalKind, TenantStatus } from '@prisma/client';
import { withIdempotency } from '@/lib/api/idempotency';
import { ApiError, jsonError, successOutcome, toApiError } from '@/lib/api/rest';
import { authenticateRequest } from '@/lib/auth/session';
import { normalizeEmail } from '@/lib/auth/crypto';
import { requireSuperadmin } from '@/lib/auth/superadmin';
import { assertEmailAvailable, assertTenantRutAvailable } from '@/lib/platform/identity';
import { loadTenantForCommand } from '@/lib/platform/queries';
import { onboardingSnapshot, writePlatformAuditLog } from '@/lib/platform/audit';

type RouteParams = { params: Promise<{ id: string }> };

export async function PUT(request: NextRequest, { params }: RouteParams) {
  try {
    const principal = await authenticateRequest(request);
    const superadmin = requireSuperadmin(principal);
    const { id } = await params;

    const body = (await request.json()) as Record<string, unknown>;
    const expectedOnboardingVersion = body.expectedOnboardingVersion;
    if (expectedOnboardingVersion !== null && typeof expectedOnboardingVersion !== 'number') {
      throw new ApiError(400, 'BAD_REQUEST', 'expectedOnboardingVersion debe ser null o un numero');
    }
    const admin = body.admin as Record<string, unknown> | undefined;
    const email = typeof admin?.email === 'string' ? normalizeEmail(admin.email) : '';
    const nombre = typeof admin?.nombre === 'string' ? admin.nombre.trim() : '';
    const apellido = typeof admin?.apellido === 'string' ? admin.apellido.trim() : '';
    const rut = typeof admin?.rut === 'string' ? admin.rut.trim() : '';
    const telefono = typeof admin?.telefono === 'string' ? admin.telefono.trim() : '';
    if (!email || !nombre || !apellido || !rut || !telefono) {
      throw new ApiError(400, 'BAD_REQUEST', 'Datos del administrador invalidos');
    }

    return withIdempotency({
      request,
      routeId: 'platform.tenant.onboarding.save',
      principalKind: PrincipalKind.USER,
      principalId: superadmin.id,
      body: { id, expectedOnboardingVersion, email, nombre, apellido, rut, telefono },
      execute: async (tx, context) => {
        const tenant = await loadTenantForCommand(tx, id);
        if (tenant.status !== TenantStatus.PREPARATION) {
          throw new ApiError(409, 'TENANT_STATE_CONFLICT', 'El onboarding solo aplica a instituciones en preparacion');
        }

        const before = await tx.tenantOnboarding.findUnique({ where: { tenantId: id } });
        if (expectedOnboardingVersion === null) {
          if (before) throw new ApiError(409, 'ONBOARDING_VERSION_CONFLICT', 'Ya existe un borrador de onboarding, reintente con su version');
        } else {
          if (!before || before.version !== expectedOnboardingVersion) {
            throw new ApiError(409, 'ONBOARDING_VERSION_CONFLICT', 'El onboarding fue modificado por otra operacion, reintente');
          }
        }

        // Early feedback only: activate() re-validates as final authority.
        if (email !== before?.email) await assertEmailAvailable(tx, email);
        if (rut !== before?.rut) await assertTenantRutAvailable(tx, id, rut);

        const onboarding = expectedOnboardingVersion === null
          ? await tx.tenantOnboarding.create({
            data: { tenantId: id, email, nombre, apellido, rut, telefono, version: 1, updatedBy: superadmin.id },
          })
          : await tx.tenantOnboarding.update({
            where: { tenantId: id },
            data: { email, nombre, apellido, rut, telefono, version: { increment: 1 }, updatedBy: superadmin.id },
          });

        await writePlatformAuditLog(tx, {
          tenantId: id,
          actorUserId: superadmin.id,
          commandId: context.commandId,
          action: 'platform.tenant.onboarding.save',
          entityType: 'TenantOnboarding',
          entityId: id,
          beforeSnapshot: onboardingSnapshot(before),
          afterSnapshot: onboardingSnapshot(onboarding),
        });
        return successOutcome(
          { tenantId: id, version: onboarding.version },
          context.meta,
        );
      },
    });
  } catch (error) {
    return jsonError(toApiError(error));
  }
}
