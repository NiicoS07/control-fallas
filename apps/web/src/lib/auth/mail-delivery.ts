import { AuthMailTemplate, Prisma, RolUsuario } from '@prisma/client';
import { encryptAuthToken } from './crypto';
import { humanizeExpiry, rolLabel, substituteVariables } from '@/lib/email/mail-template-variables';

export type MailContentSnapshot = {
  templateVersion: number;
  subject: string;
  greeting: string;
  body: string;
  buttonText: string;
  footer: string;
};

/**
 * RF046: resuelve y congela el texto de la TenantMailTemplate del
 * destinatario en el momento de encolar — nunca en el worker. El worker
 * solo reintenta el envio (misma fila, con lease/backoff); si en cambio
 * resolviera la plantilla recien al enviar, un admin editando la plantilla
 * entre el primer intento fallido y el reintento haria que el correo
 * cambiara de texto a mitad de camino. La URL de accion NO se congela aqui
 * (no es una variable de plantilla: el token solo existe en claro dentro
 * del adapter al momento de enviar) y el adapter la agrega siempre al
 * renderizar, con el texto ya congelado.
 */
async function resolveMailContentSnapshot(
  tx: Prisma.TransactionClient,
  input: {
    tenantId: string | null;
    template: AuthMailTemplate;
    expiresAt: Date;
    recipientNombre: string;
    recipientRol?: RolUsuario;
  },
): Promise<MailContentSnapshot | null> {
  if (!input.tenantId) return null;
  const custom = await tx.tenantMailTemplate.findUnique({
    where: { tenantId_template: { tenantId: input.tenantId, template: input.template } },
  });
  if (!custom) return null;

  const tenant = await tx.tenant.findUniqueOrThrow({ where: { id: input.tenantId }, select: { nombre: true } });
  const vars: Record<string, string> = {
    nombre: input.recipientNombre,
    institucion: tenant.nombre,
    rol: rolLabel(input.recipientRol),
    expiraEn: humanizeExpiry(input.expiresAt),
  };

  return {
    templateVersion: custom.version,
    subject: substituteVariables(custom.subject, vars),
    greeting: substituteVariables(custom.greeting, vars),
    body: substituteVariables(custom.body, vars),
    buttonText: substituteVariables(custom.buttonText, vars),
    footer: substituteVariables(custom.footer, vars),
  };
}

export async function materializeAuthMail(
  tx: Prisma.TransactionClient,
  input: {
    commandId: string;
    template: AuthMailTemplate;
    recipient: string;
    token: string;
    expiresAt: Date;
    tenantId: string | null;
    recipientNombre: string;
    recipientRol?: RolUsuario;
  },
) {
  const encrypted = encryptAuthToken(input.token);
  const mailContentSnapshot = await resolveMailContentSnapshot(tx, input);
  return tx.authMailDelivery.create({
    data: {
      commandId: input.commandId,
      template: input.template,
      recipient: input.recipient,
      tokenCiphertext: encrypted.ciphertext,
      keyGeneration: encrypted.keyGeneration,
      expiresAt: input.expiresAt,
      mailContentSnapshot: mailContentSnapshot as unknown as Prisma.InputJsonValue ?? Prisma.JsonNull,
    },
  });
}

