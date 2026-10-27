import { NextRequest } from 'next/server';
import { PrincipalKind } from '@prisma/client';
import { withIdempotency } from '@/lib/api/idempotency';
import { ApiError, jsonError, successOutcome, toApiError } from '@/lib/api/rest';
import { authenticateRequest } from '@/lib/auth/session';
import { requireSuperadmin } from '@/lib/auth/superadmin';
import { prisma } from '@/lib/prisma';
import {
  canonicalBrandingBody,
  parseBooleanFormField,
  parseThemeFormField,
  publishBranding,
  validateExpectedBrandingVersion,
  validateHexColor,
  validateLogoFile,
  validatePngVariantFile,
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

    // Ausente (vs. un valor explícito): se conserva lo ya publicado en vez de
    // caer a un default fijo (ver publishBranding), igual que ya hacía
    // logoAssetId/logoPngAssetId con el logo.
    const logoFondoActivoRaw = form.get('logoFondoActivo');
    const logoFondoActivo = logoFondoActivoRaw === null || String(logoFondoActivoRaw).trim() === ''
      ? undefined
      : parseBooleanFormField(logoFondoActivoRaw, 'logoFondoActivo', false);
    const logoFondoColorRaw = form.get('logoFondoColor');
    const logoFondoColor = logoFondoColorRaw === null || String(logoFondoColorRaw).trim() === ''
      ? undefined
      : validateHexColor(logoFondoColorRaw, 'logoFondoColor');

    const theme = parseThemeFormField(form.get('theme'));

    const logoField = form.get('logo');
    const logo = logoField instanceof File && logoField.size > 0
      ? await validateLogoFile(logoField)
      : null;

    const logoPngField = form.get('logoPng');
    const logoPngUploaded = logoPngField instanceof File && logoPngField.size > 0
      ? await validatePngVariantFile(logoPngField)
      : null;
    // Un logo ya PNG es su propia variante (dedupe); una `logoPng` enviada igual
    // se ignora en vez de crear un asset redundante.
    const logoPng = logo?.mimeType === 'image/png' ? null : logoPngUploaded;
    // La rasterización ocurre en el navegador al publicar: si el logo nuevo
    // no es PNG, la variante tiene que venir en la misma publicación, o el
    // PDF/correo se quedarían mostrando (o perdiendo) el logo del publish
    // anterior en vez del que se está publicando ahora.
    if (logo && logo.mimeType !== 'image/png' && !logoPng) {
      throw new ApiError(400, 'BAD_REQUEST', 'Falta la variante PNG del logo (se rasteriza en el navegador al publicar)');
    }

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
      logoFondoActivo,
      logoFondoColor,
      logoSha256: logo?.sha256 ?? null,
      logoPngSha256: logoPng?.sha256 ?? null,
      theme,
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
          logoFondoActivo,
          logoFondoColor,
          theme,
          logo,
          logoPng,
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
