import * as React from "react";
import { DEFAULT_BRANDING } from "@/lib/branding/defaults";
import { TenantMailEmail, type TenantMailBranding } from "./tenant-mail";

interface ResetPasswordEmailProps {
  nombre: string;
  resetUrl: string;
  /** Logo y colores de la institución; sin ellos, la marca genérica. */
  branding?: TenantMailBranding;
}

const resetBody = [
  "Hemos recibido una solicitud para resetear la contraseña de tu cuenta.",
  "Para crear una nueva contraseña, haz clic en el siguiente botón.",
  "Este enlace expirará en 1 hora.",
  "Si no solicitaste este cambio, ignora este correo y tu contraseña permanecerá sin cambios.",
].join(" ");

export const ResetPasswordEmail: React.FC<ResetPasswordEmailProps> = ({
  nombre,
  resetUrl,
  branding,
}) => (
  <TenantMailEmail
    greeting={`Hola ${nombre},`}
    bodyText={resetBody}
    buttonText="Resetear mi contraseña"
    buttonUrl={resetUrl}
    footer={`Este es un correo automático, por favor no respondas a este mensaje.\nControl de Fallas © ${new Date().getFullYear()}`}
    branding={branding ?? { ...DEFAULT_BRANDING, logoUrl: null }}
  />
);
