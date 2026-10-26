import * as React from 'react';

export interface TenantMailBranding {
  displayName: string;
  logoUrl: string | null;
  primaryColor: string;
  accentColor: string;
  logoFondoActivo: boolean;
  logoFondoColor: string;
}

interface TenantMailProps {
  greeting: string;
  bodyText: string;
  buttonText: string;
  buttonUrl: string;
  footer: string;
  branding: TenantMailBranding;
}

/**
 * RF046: estructura react-email compartida por cualquier correo de auth con
 * plantilla propia de tenant. Los textos llegan ya resueltos (variables
 * sustituidas, saltos de linea limpiados) desde quien construye el
 * elemento; como se insertan como texto JSX (nunca via
 * dangerouslySetInnerHTML), React los escapa automaticamente. El logo y los
 * colores salen siempre de TenantBranding — nunca del tenant que escribe la
 * plantilla.
 */
export const TenantMailEmail: React.FC<TenantMailProps> = ({
  greeting,
  bodyText,
  buttonText,
  buttonUrl,
  footer,
  branding,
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
          background-color: ${branding.primaryColor};
          color: white;
          padding: 20px;
          border-radius: 8px 8px 0 0;
          text-align: center;
        }
        .logo {
          max-height: 48px;
          margin-bottom: 10px;
        }
        .content {
          background-color: white;
          padding: 30px;
          border-radius: 0 0 8px 8px;
        }
        .button {
          display: inline-block;
          background-color: ${branding.accentColor};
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
          white-space: pre-line;
        }
      `}</style>
    </head>
    <body>
      <div className="container">
        <div className="header">
          {branding.logoUrl && (
            branding.logoFondoActivo ? (
              // Recuadro del logo con tabla + estilos en línea, no una clase
              // del <style> del <head>: Outlook de escritorio (y otros
              // clientes) no aplican CSS de un <div> ahí de forma confiable,
              // pero sí el background-color de una celda de tabla. El
              // border-radius es una mejora que Outlook de escritorio ignora
              // (Word no lo soporta en ningún elemento): ahí el recuadro
              // queda cuadrado, pero el fondo —que es lo que de verdad
              // importa para la legibilidad del logo— se respeta igual.
              <table role="presentation" cellPadding={0} cellSpacing={0} border={0} align="center" style={{ margin: '0 auto 10px' }}>
                <tbody>
                  <tr>
                    <td style={{ backgroundColor: branding.logoFondoColor, borderRadius: '12px', padding: '6px 10px' }}>
                      <img src={branding.logoUrl} alt={branding.displayName} style={{ maxHeight: '48px', display: 'block' }} />
                    </td>
                  </tr>
                </tbody>
              </table>
            ) : (
              <img src={branding.logoUrl} alt={branding.displayName} className="logo" />
            )
          )}
          <h1>{branding.displayName}</h1>
        </div>
        <div className="content">
          <p>{greeting}</p>
          <p style={{ whiteSpace: 'pre-line' }}>{bodyText}</p>

          <div style={{ textAlign: 'center' }}>
            <a href={buttonUrl} className="button">
              {buttonText}
            </a>
          </div>

          <p>O copia y pega el siguiente enlace en tu navegador:</p>
          <p style={{
            backgroundColor: '#f3f4f6',
            padding: '10px',
            borderRadius: '4px',
            wordBreak: 'break-all',
            fontSize: '14px',
          }}
          >
            {buttonUrl}
          </p>
        </div>
        <div className="footer">
          {footer}
        </div>
      </div>
    </body>
  </html>
);
