import * as React from "react";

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

const font = 'Arial, Helvetica, "Segoe UI", sans-serif';
const cell = { padding: "28px 30px", backgroundColor: "#ffffff" };

function contrastText(background: string): "#ffffff" | "#111827" {
  const hex = background.replace("#", "");
  if (!/^[\da-f]{6}$/i.test(hex)) return "#ffffff";
  const channels = [0, 2, 4].map((index) => {
    const value = parseInt(hex.slice(index, index + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  const luminance =
    0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
  return luminance > 0.179 ? "#111827" : "#ffffff";
}

/** Every essential visual property is inline because mail clients drop head styles. */
export const TenantMailEmail: React.FC<TenantMailProps> = ({
  greeting,
  bodyText,
  buttonText,
  buttonUrl,
  footer,
  branding,
}) => (
  <html lang="es">
    <head>
      <meta charSet="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <title>{branding.displayName}</title>
    </head>
    <body
      style={{
        margin: 0,
        padding: "24px 12px",
        backgroundColor: "#f3f4f6",
        fontFamily: font,
        color: "#1f2937",
        lineHeight: 1.6,
      }}
    >
      <table
        role="presentation"
        width="100%"
        cellPadding={0}
        cellSpacing={0}
        style={{ maxWidth: 600, margin: "0 auto", backgroundColor: "#f3f4f6" }}
      >
        <tbody>
          <tr>
            <td>
              <table
                role="presentation"
                width="100%"
                cellPadding={0}
                cellSpacing={0}
                style={{ borderRadius: 8, overflow: "hidden" }}
              >
                <tbody>
                  <tr>
                    <td
                      align="center"
                      style={{
                        padding: 24,
                        backgroundColor: branding.primaryColor,
                        color: contrastText(branding.primaryColor),
                        textAlign: "center",
                      }}
                    >
                      {branding.logoUrl && (
                        <table
                          role="presentation"
                          align="center"
                          cellPadding={0}
                          cellSpacing={0}
                          style={{ margin: "0 auto 10px" }}
                        >
                          <tbody>
                            <tr>
                              <td
                                style={
                                  branding.logoFondoActivo
                                    ? {
                                        backgroundColor:
                                          branding.logoFondoColor,
                                        borderRadius: 12,
                                        padding: "6px 10px",
                                      }
                                    : {}
                                }
                              >
                                <img
                                  src={branding.logoUrl}
                                  alt={branding.displayName}
                                  height="48"
                                  style={{
                                    display: "block",
                                    maxHeight: 48,
                                    width: "auto",
                                    border: 0,
                                  }}
                                />
                              </td>
                            </tr>
                          </tbody>
                        </table>
                      )}
                      <div style={{ fontSize: 22, fontWeight: 700 }}>
                        {branding.displayName}
                      </div>
                    </td>
                  </tr>
                  <tr>
                    <td style={cell}>
                      <p style={{ margin: "0 0 16px", fontSize: 16 }}>
                        {greeting}
                      </p>
                      <p
                        style={{
                          margin: "0 0 18px",
                          whiteSpace: "pre-line",
                          fontSize: 15,
                        }}
                      >
                        {bodyText}
                      </p>
                      <table
                        role="presentation"
                        align="center"
                        cellPadding={0}
                        cellSpacing={0}
                        style={{ margin: "20px auto" }}
                      >
                        <tbody>
                          <tr>
                            <td
                              align="center"
                              style={{
                                backgroundColor: branding.accentColor,
                                borderRadius: 6,
                              }}
                            >
                              <a
                                href={buttonUrl}
                                style={{
                                  display: "inline-block",
                                  padding: "12px 30px",
                                  color: contrastText(branding.accentColor),
                                  textDecoration: "none",
                                  borderRadius: 6,
                                  fontWeight: 700,
                                  fontFamily: font,
                                }}
                              >
                                {buttonText}
                              </a>
                            </td>
                          </tr>
                        </tbody>
                      </table>
                      <p style={{ margin: "22px 0 8px", fontSize: 14 }}>
                        O copia y pega este enlace en tu navegador:
                      </p>
                      <p
                        style={{
                          margin: 0,
                          padding: 10,
                          backgroundColor: "#f3f4f6",
                          borderRadius: 4,
                          wordBreak: "break-all",
                          fontSize: 13,
                        }}
                      >
                        {buttonUrl}
                      </p>
                    </td>
                  </tr>
                  <tr>
                    <td
                      style={{
                        padding: "18px 30px",
                        borderTop: "1px solid #e5e7eb",
                        backgroundColor: "#ffffff",
                        color: "#6b7280",
                        fontSize: 12,
                        whiteSpace: "pre-line",
                      }}
                    >
                      {footer}
                    </td>
                  </tr>
                </tbody>
              </table>
            </td>
          </tr>
        </tbody>
      </table>
    </body>
  </html>
);
