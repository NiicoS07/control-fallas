import { NextRequest } from 'next/server';
import { PrincipalKind } from '@prisma/client';
import { withIdempotency } from '@/lib/api/idempotency';
import { ApiError, jsonError, successOutcome, toApiError } from '@/lib/api/rest';
import { authenticateRequest } from '@/lib/auth/session';
import { requireSuperadmin } from '@/lib/auth/superadmin';
import { prisma } from '@/lib/prisma';
import {
  canonicalBrandingBody,
  publishBranding,
  validateExpectedBrandingVersion,
  validateHexColor,
  validateLogoFile,
} from '@/lib/platform/branding';

export const dynamic = 'force-dynamic';

export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const principal = await authenticateRequest(req);
    const superadmin = requireSuperadmin(principal);
    const { id: tenantId } = await params;

    const form = await req.formData();
    const expectedBrandingVersion = validateExpectedBrandingVersion(
      (() => {
        const raw = form.get('expectedBrandingVersion');
        if (raw === null) return null;
        const str = String(raw).trim();
        return str === '' || str === 'null' ? null : str;
      })(),
    );
    const primaryColor = validateHexColor(form.get('primaryColor'), 'primaryColor');
    const accentColor = validateHexColor(form.get('accentColor'), 'accentColor');
    // Clientes anteriores no envían secondaryColor: por defecto igual al primario.
    const secondaryRaw = form.get('secondaryColor');
    const secondaryColor = secondaryRaw === null || String(secondaryRaw).trim() === ''
      ? primaryColor
      : validateHexColor(secondaryRaw, 'secondaryColor');

    const logoField = form.get('logo');
    const logo = logoField instanceof File && logoField.size > 0
      ? await validateLogoFile(logoField)
      : null;

    const actorUser = await prisma.usuario.findUnique({
      where: { id: superadmin.id },
      select: { nombre: true, apellido: true, email: true },
    });
    if (!actorUser) throw new ApiError(403, 'FORBIDDEN', 'Operacion no autorizada');
    const actorName = `${actorUser.nombre}${actorUser.apellido ? ` ${actorUser.apellido}` : ''}`;

    const normalizedBody = canonicalBrandingBody({
      expectedBrandingVersion,
      primaryColor,
      accentColor,
      secondaryColor,
      logoSha256: logo?.sha256 ?? null,
    });

    return withIdempotency({
      request: req,
      routeId: 'platform.branding.publish',
      principalKind: PrincipalKind.USER,
      principalId: superadmin.id,
      body: normalizedBody,
      execute: async (tx, context) => {
        const saved = await publishBranding(tx, context, {
          tenantId,
          expectedBrandingVersion,
          primaryColor,
          accentColor,
          secondaryColor,
          logo,
          actor: superadmin,
          actorName,
          actorEmail: actorUser.email,
        });
        return successOutcome(saved, context.meta, 200);
      },
    });
  } catch (error) {
    return jsonError(toApiError(error));
  }
}
