import { transporter, EMAIL_FROM } from "./client";
import { ActivationEmail } from "./templates/activation";
import { ResetPasswordEmail } from "./templates/reset-password";
import { TenantMailEmail, TenantMailBranding } from "./templates/tenant-mail";
import { ReactElement } from "react";
import { render } from "@react-email/render";
import { resolverLogoParaCorreo, obtenerAdjuntoLogo } from "./logo-inline";
import type { SendMailOptions } from "nodemailer";

interface SendEmailParams {
  to: string;
  subject: string;
  react: ReactElement;
  attachments?: SendMailOptions["attachments"];
}

export async function sendEmail({
  to,
  subject,
  react,
  attachments,
}: SendEmailParams) {
  try {
    const [html, text] = await Promise.all([
      render(react),
      render(react, { plainText: true }),
    ]);

    const info = await transporter.sendMail({
      from: EMAIL_FROM,
      to,
      subject,
      html,
      text,
      attachments,
    });

    console.log("Email enviado:", info.messageId);
    return { success: true, messageId: info.messageId, info };
  } catch (error) {
    console.error("Error al enviar email:", error);
    throw error;
  }
}

/**
 * Deja el logo en una forma que el cliente de correo pueda mostrar: URL pública
 * tal cual, o adjunto inline (CID) cuando la URL es privada/local, porque los
 * clientes no pueden descargar una IP privada.
 */
async function prepararMarcaParaCorreo(branding: TenantMailBranding) {
  const logo = resolverLogoParaCorreo(branding.logoUrl);
  const inlineAsset =
    logo?.tipo === "cid" ? await obtenerAdjuntoLogo(logo.assetId) : null;
  const logoUrl =
    logo?.tipo === "cid" && inlineAsset
      ? `cid:${logo.cid}`
      : logo?.tipo === "url"
        ? logo.src
        : null;
  const attachments =
    logo?.tipo === "cid" && inlineAsset
      ? [{ ...inlineAsset, cid: logo.cid }]
      : undefined;
  return { branding: { ...branding, logoUrl }, attachments };
}

export async function sendActivationEmail(
  email: string,
  nombre: string,
  activationToken: string,
  rol: string,
  branding?: TenantMailBranding,
) {
  const baseUrl = process.env.NEXTAUTH_URL || "http://localhost:3000";
  const activationUrl = `${baseUrl}/auth/activate?token=${activationToken}`;

  const rolNames: Record<string, string> = {
    ADMIN: "Administrador",
    SOPORTE_TECNICO: "Soporte Técnico",
  };

  const marca = branding ? await prepararMarcaParaCorreo(branding) : null;

  return sendEmail({
    to: email,
    subject: "¡Activa tu cuenta en el Sistema de Control de Fallas!",
    react: ActivationEmail({
      nombre,
      activationUrl,
      rol: rolNames[rol] || rol,
      branding: marca?.branding,
    }) as ReactElement,
    attachments: marca?.attachments,
  });
}

export async function sendPasswordResetEmail(
  email: string,
  nombre: string,
  resetToken: string,
  branding?: TenantMailBranding,
) {
  const baseUrl = process.env.NEXTAUTH_URL || "http://localhost:3000";
  const resetUrl = `${baseUrl}/auth/reset-password?token=${resetToken}`;

  const marca = branding ? await prepararMarcaParaCorreo(branding) : null;

  return sendEmail({
    to: email,
    subject: "Reseteo de contraseña - Sistema de Control de Fallas",
    react: ResetPasswordEmail({
      nombre,
      resetUrl,
      branding: marca?.branding,
    }) as ReactElement,
    attachments: marca?.attachments,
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
  const marca = await prepararMarcaParaCorreo(input.branding);
  return sendEmail({
    to: input.to,
    subject: input.subject,
    react: TenantMailEmail({
      greeting: input.greeting,
      bodyText: input.bodyText,
      buttonText: input.buttonText,
      buttonUrl: input.buttonUrl,
      footer: input.footer,
      branding: marca.branding,
    }) as ReactElement,
    attachments: marca.attachments,
  });
}
