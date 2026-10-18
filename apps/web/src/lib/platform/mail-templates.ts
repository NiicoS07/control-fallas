import { AuthMailTemplate, Prisma, RolUsuario } from '@prisma/client';
import { ApiError } from '@/lib/api/rest';
import type { AuthenticatedPrincipal } from '@/lib/auth/session';
import { extractVariables, hasLineBreakOrControlChar, MAIL_TEMPLATE_VARIABLES } from '@/lib/email/mail-template-variables';

const FIELD_LIMITS = {
  subject: 150,
  greeting: 200,
  body: 2000,
  buttonText: 60,
  footer: 1000,
} as const;

export type MailTemplateFields = {
  subject: string;
  greeting: string;
  body: string;
  buttonText: string;
  footer: string;
};

/**
 * RF046: la misma pestaña "Correos" sirve al superadmin (en
 * `platform/institutions/[id]`) y al admin de su propio tenant — este es el
 * unico guard dual de ese tipo en la base; el resto de `platform/institutions`
 * sigue siendo superadmin-only.
 */
export function requirePlatformOrTenantAdmin(principal: AuthenticatedPrincipal, tenantId: string): void {
  if (principal.kind === 'USER' && principal.role === RolUsuario.SUPERADMIN && principal.tenantId === null) return;
  if (principal.kind === 'USER' && principal.role === RolUsuario.ADMIN && principal.tenantId === tenantId) return;
  throw new ApiError(403, 'FORBIDDEN', 'Operacion no autorizada');
}

export function parseMailTemplateType(raw: unknown): AuthMailTemplate {
  if (raw === AuthMailTemplate.ACTIVATION || raw === AuthMailTemplate.RESET_PASSWORD) return raw;
  throw new ApiError(400, 'BAD_REQUEST', "template debe ser 'ACTIVATION' o 'RESET_PASSWORD'");
}

function requireField(body: Record<string, unknown>, field: keyof typeof FIELD_LIMITS): string {
  const raw = body[field];
  if (typeof raw !== 'string' || !raw.trim()) {
    throw new ApiError(400, 'BAD_REQUEST', `${field} es requerido`);
  }
  const value = raw.trim();
  if (value.length > FIELD_LIMITS[field]) {
    throw new ApiError(400, 'BAD_REQUEST', `${field} supera el largo maximo de ${FIELD_LIMITS[field]} caracteres`);
  }
  return value;
}

/**
 * Valida largos, variables de lista blanca por tipo y que el asunto no
 * tenga saltos de linea ni caracteres de control (evita inyeccion de
 * cabeceras si el asunto se usa directamente como header SMTP) — cubre
 * `\r`/`\n`, otros caracteres de control (p. ej. NEL/U+0085) y los
 * separadores de linea/parrafo Unicode (U+2028/U+2029), no solo `\r`/`\n`
 * literales.
 */
export function validateMailTemplateFields(
  template: AuthMailTemplate,
  body: Record<string, unknown>,
): MailTemplateFields {
  const subject = requireField(body, 'subject');
  if (hasLineBreakOrControlChar(subject)) {
    throw new ApiError(400, 'BAD_REQUEST', 'El asunto no puede contener saltos de linea');
  }
  const greeting = requireField(body, 'greeting');
  const bodyText = requireField(body, 'body');
  const buttonText = requireField(body, 'buttonText');
  const footer = requireField(body, 'footer');

  const allowed = new Set(MAIL_TEMPLATE_VARIABLES[template]);
  const fields: Record<string, string> = { subject, greeting, body: bodyText, buttonText, footer };
  for (const [field, text] of Object.entries(fields)) {
    for (const variable of extractVariables(text)) {
      if (!allowed.has(variable)) {
        throw new ApiError(400, 'BAD_REQUEST', `Variable desconocida {{${variable}}} en ${field}`);
      }
    }
  }

  return { subject, greeting, body: bodyText, buttonText, footer };
}

export function validateExpectedTemplateVersion(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number' && Number.isInteger(value) && value >= 1) return value;
  throw new ApiError(400, 'BAD_REQUEST', 'expectedTemplateVersion debe ser null o un entero >= 1');
}

export type UpsertMailTemplateInput = MailTemplateFields & {
  tenantId: string;
  template: AuthMailTemplate;
  expectedTemplateVersion: number | null;
};

export async function upsertMailTemplate(tx: Prisma.TransactionClient, input: UpsertMailTemplateInput) {
  const existing = await tx.tenantMailTemplate.findUnique({
    where: { tenantId_template: { tenantId: input.tenantId, template: input.template } },
  });
  const currentVersion = existing?.version ?? null;
  if (input.expectedTemplateVersion !== currentVersion) {
    throw new ApiError(
      409,
      'MAIL_TEMPLATE_VERSION_CONFLICT',
      'La plantilla de correo cambio desde la lectura',
      { currentVersion },
    );
  }

  return tx.tenantMailTemplate.upsert({
    where: { tenantId_template: { tenantId: input.tenantId, template: input.template } },
    create: {
      tenantId: input.tenantId,
      template: input.template,
      subject: input.subject,
      greeting: input.greeting,
      body: input.body,
      buttonText: input.buttonText,
      footer: input.footer,
      version: 1,
    },
    update: {
      subject: input.subject,
      greeting: input.greeting,
      body: input.body,
      buttonText: input.buttonText,
      footer: input.footer,
      version: { increment: 1 },
    },
  });
}

export function mailTemplateAuditSnapshot(row: {
  subject: string; greeting: string; body: string; buttonText: string; footer: string; version: number;
} | null) {
  if (!row) return null;
  return {
    subject: row.subject,
    greeting: row.greeting,
    body: row.body,
    buttonText: row.buttonText,
    footer: row.footer,
    version: row.version,
  };
}
