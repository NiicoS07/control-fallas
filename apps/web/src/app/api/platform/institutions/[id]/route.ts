import { NextRequest } from 'next/server';
import { PrincipalKind } from '@prisma/client';
import { withIdempotency } from '@/lib/api/idempotency';
import { ApiError, jsonError, jsonSuccess, successOutcome, toApiError } from '@/lib/api/rest';
import { authenticateRequest } from '@/lib/auth/session';
import { requireSuperadmin } from '@/lib/auth/superadmin';
import { assertSlugAvailable } from '@/lib/platform/identity';
import { assertTenantVersion, isValidSlug, loadTenantForCommand, normalizeSlug } from '@/lib/platform/queries';
import { tenantSnapshot, writePlatformAuditLog } from '@/lib/platform/audit';
import { checkActivationReadiness } from '@/lib/platform/readiness';
import { computeQuotaUsage, quotaAlertLevel } from '@/lib/platform/quota-usage';
import { prisma } from '@/lib/prisma';
import { validateTenantTheme, type TenantTheme } from '@control-fallas/shared';

type RouteParams = { params: Promise<{ id: string }> };

export async function GET(request: NextRequest, { params }: RouteParams) {
  try {
    const principal = await authenticateRequest(request);
    requireSuperadmin(principal);
    const { id } = await params;

    const tenant = await prisma.tenant.findUnique({
      where: { id },
      include: {
        branding: { include: { logoAsset: { select: { mimeType: true } } } },
        quota: true,
        onboarding: true,
        primaryAdmin: { select: { id: true, email: true, nombre: true, apellido: true, accountState: true } },
      },
    });
    if (!tenant) throw new ApiError(404, 'NOT_FOUND', 'Institucion no encontrada');

    const [usage, readiness] = await Promise.all([
      computeQuotaUsage(prisma, tenant.id),
      checkActivationReadiness(prisma, tenant.id),
    ]);

    const quotas = tenant.quota
      ? {
        maxAdmins: tenant.quota.maxAdmins,
        maxSupportUsers: tenant.quota.maxSupportUsers,
        maxEquipment: tenant.quota.maxEquipment,
        maxSpaces: tenant.quota.maxSpaces,
        version: tenant.quota.version,
        usage,
        alerts: {
          admins: quotaAlertLevel(usage.admins, tenant.quota.maxAdmins),
          supportUsers: quotaAlertLevel(usage.supportUsers, tenant.quota.maxSupportUsers),
          equipment: quotaAlertLevel(usage.equipment, tenant.quota.maxEquipment),
          spaces: quotaAlertLevel(usage.spaces, tenant.quota.maxSpaces),
        },
      }
      : null;

    return jsonSuccess({
      id: tenant.id,
      slug: tenant.slug,
      nombre: tenant.nombre,
      status: tenant.status,
      version: tenant.version,
      accessEpoch: tenant.accessEpoch,
      provisionedAt: tenant.provisionedAt,
      firstActivatedAt: tenant.firstActivatedAt,
      statusChangedAt: tenant.statusChangedAt,
      readiness,
      branding: tenant.branding
        ? {
          primaryColor: tenant.branding.primaryColor,
          accentColor: tenant.branding.accentColor,
          secondaryColor: tenant.branding.secondaryColor,
          logoFondoActivo: tenant.branding.logoFondoActivo,
          logoFondoColor: tenant.branding.logoFondoColor,
          logoPadding: tenant.branding.logoPadding,
          logoRadiusPercent: tenant.branding.logoRadiusPercent,
          logoSizeWeb: tenant.branding.logoSizeWeb,
          logoSizeDesktop: tenant.branding.logoSizeDesktop,
          logoAssetId: tenant.branding.logoAssetId,
          logoMimeType: tenant.branding.logoAsset?.mimeType ?? null,
          logoPngAssetId: tenant.branding.logoPngAssetId,
          // Defensa en profundidad (igual que fetchTenantBranding del lado
          // público): ya se validó al publicar, pero no se confía ciegamente
          // en lo que haya quedado en la fila.
          theme: (() => {
            const result = validateTenantTheme(tenant.branding.theme);
            return result.ok ? (result.value as TenantTheme | null) : null;
          })(),
          version: tenant.branding.version,
          publishedAt: tenant.branding.publishedAt,
        }
        : null,
      quotas,
      onboarding: tenant.onboarding
        ? {
          email: tenant.onboarding.email,
          nombre: tenant.onboarding.nombre,
          apellido: tenant.onboarding.apellido,
          rut: tenant.onboarding.rut,
          telefono: tenant.onboarding.telefono,
          version: tenant.onboarding.version,
        }
        : null,
      primaryAdmin: tenant.primaryAdmin,
    });
  } catch (error) {
    return jsonError(toApiError(error));
  }
}

export async function PATCH(request: NextRequest, { params }: RouteParams) {
  try {
    const principal = await authenticateRequest(request);
    const superadmin = requireSuperadmin(principal);
    const { id } = await params;

    const body = (await request.json()) as Record<string, unknown>;
    const expectedTenantVersion = body.expectedTenantVersion;
    if (typeof expectedTenantVersion !== 'number') {
      throw new ApiError(400, 'BAD_REQUEST', 'expectedTenantVersion es requerido');
    }
    const nombre = typeof body.nombre === 'string' ? body.nombre.trim() : undefined;
    const slug = typeof body.slug === 'string' ? normalizeSlug(body.slug) : undefined;
    if (nombre !== undefined && !nombre) throw new ApiError(400, 'BAD_REQUEST', 'nombre invalido');
    if (slug !== undefined && !isValidSlug(slug)) throw new ApiError(400, 'BAD_REQUEST', 'slug invalido');
    if (nombre === undefined && slug === undefined) {
      throw new ApiError(400, 'BAD_REQUEST', 'nombre o slug son requeridos');
    }

    return withIdempotency({
      request,
      routeId: 'platform.tenant.update',
      principalKind: PrincipalKind.USER,
      principalId: superadmin.id,
      body: { id, expectedTenantVersion, nombre, slug },
      execute: async (tx, context) => {
        const before = await loadTenantForCommand(tx, id);
        assertTenantVersion(before, expectedTenantVersion);
        if (slug !== undefined && slug !== before.slug) {
          await assertSlugAvailable(tx, slug, before.id);
        }

        const updated = await tx.tenant.update({
          where: { id },
          data: {
            ...(nombre !== undefined ? { nombre } : {}),
            ...(slug !== undefined ? { slug } : {}),
            version: { increment: 1 },
          },
        });
        await writePlatformAuditLog(tx, {
          tenantId: updated.id,
          actorUserId: superadmin.id,
          commandId: context.commandId,
          action: 'platform.tenant.update',
          entityType: 'Tenant',
          entityId: updated.id,
          beforeSnapshot: tenantSnapshot(before),
          afterSnapshot: tenantSnapshot(updated),
        });
        return successOutcome(
          { id: updated.id, slug: updated.slug, nombre: updated.nombre, version: updated.version },
          context.meta,
        );
      },
    });
  } catch (error) {
    return jsonError(toApiError(error));
  }
}
