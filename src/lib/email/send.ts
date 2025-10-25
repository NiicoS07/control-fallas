import { resend, EMAIL_FROM } from './client';
import { ActivationEmail } from './templates/activation';
import { ResetPasswordEmail } from './templates/reset-password';
import { ReactElement } from 'react';

interface SendEmailParams {
  to: string;
  subject: string;
  react: ReactElement;
}

export async function sendEmail({ to, subject, react }: SendEmailParams) {
  try {
    const { data, error } = await resend.emails.send({
      from: EMAIL_FROM,
      to,
      subject,
      react,
    });

    if (error) {
      console.error('Error al enviar email:', error);
      throw new Error('No se pudo enviar el email');
    }

    return data;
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
    DOCENTE_CREDENTIAL: 'Docente',
  };

  return sendEmail({
    to: email,
    subject: '¡Activa tu cuenta en el Sistema de Control de Fallas!',
    react: ActivationEmail({
      nombre,
      activationUrl,
      rol: rolNames[rol] || rol,
    }),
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
    }),
  });
}
