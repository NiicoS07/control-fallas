import { NextRequest } from 'next/server';
import { ReactElement } from 'react';
import { render } from '@react-email/render';
import { ApiError, jsonError, jsonSuccess, toApiError } from '@/lib/api/rest';
import { authenticateRequest } from '@/lib/auth/session';
import { parseMailTemplateType, requirePlatformOrTenantAdmin, validateMailTemplateFields } from '@/lib/platform/mail-templates';
import { humanizeExpiry, rolLabel, substituteVariables } from '@/lib/email/mail-template-variables';
import { resolveMailBranding } from '@/lib/email/resolve-mail-branding';
import { TenantMailEmail } from '@/lib/email/templates/tenant-mail';
import { prisma } from '@/lib/prisma';

type RouteParams = { params: Promise<{ id: string }> };

/**
 * RF046: vista previa con datos ficticios, sobre el borrador que el admin
 * esta editando (no requiere guardar primero). La URL de accion es un
 * placeholder fijo — igual que en un correo real, nunca la elige el admin.
 */
export async function POST(request: NextRequest, { params }: RouteParams) {
  try {
    const principal = await authenticateRequest(request);
    const { id: tenantId } = await params;
    requirePlatformOrTenantAdmin(principal, tenantId);

    const tenant = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { id: true, nombre: true } });
    if (!tenant) throw new ApiError(404, 'NOT_FOUND', 'Institucion no encontrada');

    const body = (await request.json()) as Record<string, unknown>;
    const template = parseMailTemplateType(body.template);
    const fields = validateMailTemplateFields(template, body);

    const fakeExpiresAt = new Date(Date.now() + 48 * 60 * 60 * 1000);
    const vars: Record<string, string> = {
      nombre: 'Nombre Apellido',
      institucion: tenant.nombre,
      rol: rolLabel('ADMIN'),
      expiraEn: humanizeExpiry(fakeExpiresAt),
    };

    const branding = await resolveMailBranding(tenantId);
    const baseUrl = process.env.NEXTAUTH_URL || 'http://localhost:3000';
    const buttonUrl = `${baseUrl}/auth/activate?token=preview`;

    const html = await render(TenantMailEmail({
      greeting: substituteVariables(fields.greeting, vars),
      bodyText: substituteVariables(fields.body, vars),
      buttonText: substituteVariables(fields.buttonText, vars),
      buttonUrl,
      footer: substituteVariables(fields.footer, vars),
      branding,
    }) as ReactElement);

    return jsonSuccess({ subject: substituteVariables(fields.subject, vars), html });
  } catch (error) {
    return jsonError(toApiError(error));
  }
}
