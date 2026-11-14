import "./globals.css";
import "flowbite";
import LayoutContent from "./components/LayoutContent";
import SessionProvider from "@/components/providers/SessionProvider";
import { SessionValidator } from "@/components/SessionValidator";
import { BrandingProvider } from "@/contexts/BrandingContext";
import { DEFAULT_BRANDING } from "@/lib/branding/defaults";
import { getTenantBrandingForSession } from "@/lib/branding/getTenantBranding";
import { buildThemeStyleTag } from "@/lib/branding/themeCssVars";

const themeScript = `
(function() {
  try {
    var stored = localStorage.getItem('theme');
    var prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    // Misma regla que lib/tema.ts: sin valor guardado, o con 'system', manda el sistema.
    var nextTheme = stored === 'dark' || ((!stored || stored === 'system') && prefersDark) ? 'dark' : 'light';
    document.documentElement.classList.toggle('dark', nextTheme === 'dark');
    document.documentElement.style.colorScheme = nextTheme === 'dark' ? 'dark' : 'light';
  } catch (error) {
    document.documentElement.classList.remove('dark');
    document.documentElement.style.colorScheme = 'light';
  }
})();
`;

export const metadata = {
  title: "Control de Fallas",
  description: "Gestión de incidencias en laboratorios",
  // icon.svg, favicon.ico and apple-icon.png in this folder are picked up by
  // the Next.js file conventions; the SVG switches to the dark variant itself.
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Server-side fetch of the authenticated session's tenant branding avoids a
  // client-side waterfall: the public branding endpoint needs no auth, but
  // the tenant slug that selects it comes from the session (login/platform
  // pages resolve no tenantSlug and fall back to DEFAULT_BRANDING below).
  const branding = await getTenantBrandingForSession();
  const brandCssVars = {
    "--brand-primary": branding?.primaryColor ?? DEFAULT_BRANDING.primaryColor,
    "--brand-accent": branding?.accentColor ?? DEFAULT_BRANDING.accentColor,
    "--brand-secondary": branding?.secondaryColor ?? DEFAULT_BRANDING.secondaryColor,
  } as React.CSSProperties;
  // Tokens de navbar/footer/botones (ticket tema-base): claro y oscuro se
  // emiten juntos en un <style>, no en el style inline de arriba, porque la
  // variante oscura necesita su propio selector `.dark` (ver themeCssVars.ts).
  const themeStyleTag = buildThemeStyleTag(branding?.theme ?? DEFAULT_BRANDING.theme);

  return (
    <html lang="es" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
        <style dangerouslySetInnerHTML={{ __html: themeStyleTag }} />
      </head>
      <body
        className="bg-slate-50 dark:bg-zinc-900 flex flex-col min-h-dvh transition-colors"
        style={brandCssVars}
      >
        <SessionProvider>
          <BrandingProvider branding={branding}>
            <SessionValidator />
            <LayoutContent>{children}</LayoutContent>
          </BrandingProvider>
        </SessionProvider>
      </body>
    </html>
  );
}
