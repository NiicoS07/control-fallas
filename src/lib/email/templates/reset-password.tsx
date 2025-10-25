import * as React from 'react';

interface ResetPasswordEmailProps {
  nombre: string;
  resetUrl: string;
}

export const ResetPasswordEmail: React.FC<ResetPasswordEmailProps> = ({
  nombre,
  resetUrl,
}) => (
  <html>
    <head>
      <style>{`
        body {
          font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;
          line-height: 1.6;
          color: #333;
          max-width: 600px;
          margin: 0 auto;
          padding: 20px;
        }
        .container {
          background-color: #f8f9fa;
          border-radius: 8px;
          padding: 30px;
        }
        .header {
          background-color: #dc2626;
          color: white;
          padding: 20px;
          border-radius: 8px 8px 0 0;
          text-align: center;
        }
        .content {
          background-color: white;
          padding: 30px;
          border-radius: 0 0 8px 8px;
        }
        .button {
          display: inline-block;
          background-color: #dc2626;
          color: white;
          padding: 12px 30px;
          text-decoration: none;
          border-radius: 6px;
          margin: 20px 0;
          font-weight: 600;
        }
        .footer {
          margin-top: 30px;
          padding-top: 20px;
          border-top: 1px solid #e5e7eb;
          font-size: 14px;
          color: #6b7280;
        }
        .warning {
          background-color: #fee2e2;
          border-left: 4px solid #dc2626;
          padding: 12px;
          margin: 20px 0;
          border-radius: 4px;
        }
      `}</style>
    </head>
    <body>
      <div className="container">
        <div className="header">
          <h1>Reseteo de Contraseña</h1>
          <p style={{ fontSize: '16px', marginTop: '10px', opacity: 0.9 }}>
            Sistema de Control de Fallas - Inacap
          </p>
        </div>
        <div className="content">
          <p>Hola <strong>{nombre}</strong>,</p>

          <p>Hemos recibido una solicitud para resetear la contraseña de tu cuenta.</p>

          <p>Para crear una nueva contraseña, haz clic en el siguiente botón:</p>

          <div style={{ textAlign: 'center' }}>
            <a href={resetUrl} className="button">
              Resetear mi contraseña
            </a>
          </div>

          <p>O copia y pega el siguiente enlace en tu navegador:</p>
          <p style={{
            backgroundColor: '#f3f4f6',
            padding: '10px',
            borderRadius: '4px',
            wordBreak: 'break-all',
            fontSize: '14px'
          }}>
            {resetUrl}
          </p>

          <div className="warning">
            <strong>⚠️ Importante:</strong> Este enlace expirará en 1 hora.
          </div>

          <p>Si no solicitaste este cambio, ignora este correo y tu contraseña permanecerá sin cambios.</p>
        </div>
        <div className="footer">
          <p>Este es un correo automático, por favor no respondas a este mensaje.</p>
          <p>Sistema de Control de Fallas - Inacap © {new Date().getFullYear()}</p>
        </div>
      </div>
    </body>
  </html>
);
