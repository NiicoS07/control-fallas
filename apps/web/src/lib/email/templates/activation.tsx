import * as React from "react";
import { DEFAULT_BRANDING } from "@/lib/branding/defaults";
import { TenantMailEmail } from "./tenant-mail";

interface ActivationEmailProps {
  nombre: string;
  activationUrl: string;
  rol: string;
}

const activationBody = [
  "¡Bienvenido!",
  "",
  `Se ha creado una cuenta para ti en el Sistema de Control de Fallas con el rol de {rol}.`,
  "Para activar tu cuenta y establecer tu contraseña, haz clic en el siguiente botón.",
  "Este enlace expirará en 48 horas.",
].join("\n");

export const ActivationEmail: React.FC<ActivationEmailProps> = ({
  nombre,
  activationUrl,
  rol,
}) => (
  <TenantMailEmail
    greeting={`Hola ${nombre},`}
    bodyText={activationBody.replace("{rol}", rol)}
    buttonText="Activar mi cuenta"
    buttonUrl={activationUrl}
    footer={`Este es un correo automático, por favor no respondas a este mensaje.\nControl de Fallas © ${new Date().getFullYear()}`}
    branding={{ ...DEFAULT_BRANDING, logoUrl: null }}
  />
);
