import { AuthMailTemplate } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { sendActivationEmail, sendPasswordResetEmail } from '@/lib/email/send';
import type { AuthMailAdapter } from './mail-worker';

export const authMailAdapter: AuthMailAdapter = {
  async send({ template, recipient, token }) {
    const usuario = await prisma.usuario.findUnique({
      where: { email: recipient },
      select: { nombre: true, rol: true },
    });
    const nombre = usuario?.nombre ?? recipient;

    switch (template) {
      case AuthMailTemplate.ACTIVATION:
        await sendActivationEmail(recipient, nombre, token, usuario?.rol ?? 'SOPORTE_TECNICO');
        return;
      case AuthMailTemplate.RESET_PASSWORD:
        await sendPasswordResetEmail(recipient, nombre, token);
        return;
      default:
        throw new Error(`Unsupported AuthMailTemplate: ${template satisfies never}`);
    }
  },
};
