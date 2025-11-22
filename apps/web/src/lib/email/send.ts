import { transporter, EMAIL_FROM } from './client';
import { ActivationEmail } from './templates/activation';
import { ResetPasswordEmail } from './templates/reset-password';
import { ReactElement } from 'react';
import { render } from '@react-email/render';

interface SendEmailParams {
  to: string;
  subject: string;
  react: ReactElement;
}

export async function sendEmail({ to, subject, react }: SendEmailParams) {
  try {
    const html = await render(react);

    const info = await transporter.sendMail({
      from: EMAIL_FROM,
      to,
      subject,
      html,
    });

    console.log('Email enviado:', info.messageId);
    return { success: true, messageId: info.messageId };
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
