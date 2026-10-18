import { NextRequest } from 'next/server';
import { AuthMailTemplate, PrincipalKind } from '@prisma/client';
import { withIdempotency } from '@/lib/api/idempotency';
import { ApiError, jsonError, jsonSuccess, successOutcome, toApiError } from '@/lib/api/rest';
import { authenticateRequest } from '@/lib/auth/session';
import {
  mailTemplateAuditSnapshot,
  parseMailTemplateType,
  requirePlatformOrTenantAdmin,
  upsertMailTemplate,
  validateExpectedTemplateVersion,
  validateMailTemplateFields,
} from '@/lib/platform/mail-templates';
import { MAIL_TEMPLATE_VARIABLES } from '@/lib/email/mail-template-variables';
import { writePlatformAuditLog } from '@/lib/platform/audit';
import { prisma } from '@/lib/prisma';

type RouteParams = { params: Promise<{ id: string }> };

export async function GET(request: NextRequest, { params }: RouteParams) {
  try {
    const principal = await authenticateRequest(request);
    const { id: tenantId } = await params;
    requirePlatformOrTenantAdmin(principal, tenantId);

    const tenant = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { id: true } });
    if (!tenant) throw new ApiError(404, 'NOT_FOUND', 'Institucion no encontrada');

    const rows = await prisma.tenantMailTemplate.findMany({ where: { tenantId } });
    const byType = new Map(rows.map((row) => [row.template, row]));

    const templates = Object.fromEntries(
      Object.values(AuthMailTemplate).map((type) => {
        const row = byType.get(type);
        return [type, row
          ? {
            subject: row.subject,
            greeting: row.greeting,
            body: row.body,
            buttonText: row.buttonText,
            footer: row.footer,
            version: row.version,
          }
          : null];
      }),
    );

    return jsonSuccess({ tenantId, templates, variables: MAIL_TEMPLATE_VARIABLES });
  } catch (error) {
    return jsonError(toApiError(error));
  }
}

export async function PUT(request: NextRequest, { params }: RouteParams) {
  try {
    const principal = await authenticateRequest(request);
    const { id: tenantId } = await params;
    requirePlatformOrTenantAdmin(principal, tenantId);
    if (principal.kind !== 'USER') throw new ApiError(403, 'FORBIDDEN', 'Operacion no autorizada');
    const actorId = principal.id;

    const body = (await request.json()) as Record<string, unknown>;
    const template = parseMailTemplateType(body.template);
    const expectedTemplateVersion = validateExpectedTemplateVersion(body.expectedTemplateVersion);
    const fields = validateMailTemplateFields(template, body);

    return withIdempotency({
      request,
      routeId: 'platform.tenant.mailTemplate.update',
      principalKind: PrincipalKind.USER,
      principalId: actorId,
      body: { tenantId, template, expectedTemplateVersion, ...fields },
      execute: async (tx, context) => {
        const tenant = await tx.tenant.findUnique({ where: { id: tenantId } });
        if (!tenant) throw new ApiError(404, 'NOT_FOUND', 'Institucion no encontrada');

        const before = await tx.tenantMailTemplate.findUnique({
          where: { tenantId_template: { tenantId, template } },
        });

        const saved = await upsertMailTemplate(tx, {
          tenantId,
          template,
          expectedTemplateVersion,
          ...fields,
        });

        await writePlatformAuditLog(tx, {
          tenantId,
          actorUserId: actorId,
          commandId: context.commandId,
          action: 'platform.tenant.mailTemplate.update',
          entityType: 'TenantMailTemplate',
          entityId: saved.id,
          beforeSnapshot: mailTemplateAuditSnapshot(before),
          afterSnapshot: mailTemplateAuditSnapshot(saved),
        });

        return successOutcome(
          {
            tenantId,
            template,
            subject: saved.subject,
            greeting: saved.greeting,
            body: saved.body,
            buttonText: saved.buttonText,
            footer: saved.footer,
            version: saved.version,
          },
          context.meta,
        );
      },
    });
  } catch (error) {
    return jsonError(toApiError(error));
  }
}
