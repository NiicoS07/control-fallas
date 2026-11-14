import { transporter, EMAIL_FROM } from './client';
import { ActivationEmail } from './templates/activation';
import { ResetPasswordEmail } from './templates/reset-password';
import { TenantMailEmail, TenantMailBranding } from './templates/tenant-mail';
import { ReactElement } from 'react';
import { render } from '@react-email/render';

interface SendEmailParams {
  to: string;
  subject: string;
  react: ReactElement;
}

export async function sendEmail({ to, subject, react }: SendEmailParams) {
  try {
    const [html, text] = await Promise.all([render(react), render(react, { plainText: true })]);

    const info = await transporter.sendMail({
      from: EMAIL_FROM,
      to,
      subject,
      html,
      text,
    });

    console.log('Email enviado:', info.messageId);
    return { success: true, messageId: info.messageId, info };
  } catch (error) {
    console.error('Error al enviar email:', error);
    throw error;
  }
}

export async function sendActivationEmail(
  email: string,
  nombre: string,
  activationToken: string,
  rol: string
) {
  const baseUrl = process.env.NEXTAUTH_URL || 'http://localhost:3000';
  const activationUrl = `${baseUrl}/auth/activate?token=${activationToken}`;

  const rolNames: Record<string, string> = {
    ADMIN: 'Administrador',
    SOPORTE_TECNICO: 'Soporte Técnico',
  };

  return sendEmail({
    to: email,
    subject: '¡Activa tu cuenta en el Sistema de Control de Fallas!',
    react: ActivationEmail({
      nombre,
      activationUrl,
      rol: rolNames[rol] || rol,
    }) as ReactElement,
  });
}

export async function sendPasswordResetEmail(
  email: string,
  nombre: string,
  resetToken: string
) {
  const baseUrl = process.env.NEXTAUTH_URL || 'http://localhost:3000';
  const resetUrl = `${baseUrl}/auth/reset-password?token=${resetToken}`;

  return sendEmail({
    to: email,
    subject: 'Reseteo de contraseña - Sistema de Control de Fallas',
    react: ResetPasswordEmail({
      nombre,
      resetUrl,
    }) as ReactElement,
  });
}

/**
 * RF046: correo de activacion/reseteo con la plantilla propia de un tenant
 * (textos ya resueltos y congelados al encolar) mas el logo/colores de su
 * TenantBranding. Un tenant sin plantilla nunca llega aqui — sigue el
 * camino de siempre (sendActivationEmail/sendPasswordResetEmail), byte a
 * byte igual que antes de este ticket.
 */
export async function sendTenantMailTemplate(input: {
  to: string;
  subject: string;
  greeting: string;
  bodyText: string;
  buttonText: string;
  buttonUrl: string;
  footer: string;
  branding: TenantMailBranding;
}) {
  return sendEmail({
    to: input.to,
    subject: input.subject,
    react: TenantMailEmail({
      greeting: input.greeting,
      bodyText: input.bodyText,
      buttonText: input.buttonText,
      buttonUrl: input.buttonUrl,
      footer: input.footer,
      branding: input.branding,
    }) as ReactElement,
  });
}
