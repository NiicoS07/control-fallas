import { AuthMailTemplate } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { sendActivationEmail, sendPasswordResetEmail, sendTenantMailTemplate } from '@/lib/email/send';
import { resolveMailBranding } from '@/lib/email/resolve-mail-branding';
import type { MailContentSnapshot } from './mail-delivery';
import type { AuthMailAdapter } from './mail-worker';

function baseUrl(): string {
  return process.env.NEXTAUTH_URL || 'http://localhost:3000';
}

export const authMailAdapter: AuthMailAdapter = {
  async send({ template, recipient, token, mailContentSnapshot }) {
    const usuario = await prisma.usuario.findUnique({
      where: { email: recipient },
      select: { nombre: true, rol: true, tenantId: true },
    });
    const nombre = usuario?.nombre ?? recipient;

    const snapshot = mailContentSnapshot as unknown as MailContentSnapshot | null;
    if (snapshot && usuario?.tenantId) {
      const branding = await resolveMailBranding(usuario.tenantId);
      const baseUrlValue = baseUrl();
      const buttonUrl = template === AuthMailTemplate.ACTIVATION
        ? `${baseUrlValue}/auth/activate?token=${token}`
        : `${baseUrlValue}/auth/reset-password?token=${token}`;
      await sendTenantMailTemplate({
        to: recipient,
        subject: snapshot.subject,
        greeting: snapshot.greeting,
        bodyText: snapshot.body,
        buttonText: snapshot.buttonText,
        buttonUrl,
        footer: snapshot.footer,
        branding,
      });
      return;
    }

    // Sin plantilla propia se usan los textos por omisión, pero con el logo y los
    // colores de la institución del destinatario (si se conoce).
    const branding = usuario?.tenantId ? await resolveMailBranding(usuario.tenantId) : undefined;

    switch (template) {
      case AuthMailTemplate.ACTIVATION:
        await sendActivationEmail(recipient, nombre, token, usuario?.rol ?? 'SOPORTE_TECNICO', branding);
        return;
      case AuthMailTemplate.RESET_PASSWORD:
        await sendPasswordResetEmail(recipient, nombre, token, branding);
        return;
      default:
        throw new Error(`Unsupported AuthMailTemplate: ${template satisfies never}`);
    }
  },
};
