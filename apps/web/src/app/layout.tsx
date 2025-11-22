import "./globals.css";
import "flowbite";
import LayoutContent from "./components/LayoutContent";
import SessionProvider from "@/components/providers/SessionProvider";
import { SessionValidator } from "@/components/SessionValidator";

const themeScript = `
(function() {
  try {
    var stored = localStorage.getItem('theme');
    var prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    var nextTheme = stored === 'dark' || (!stored && prefersDark) ? 'dark' : 'light';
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
  description: "Prototipo con Next.js + Tailwind + Flowbite",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="bg-slate-50 dark:bg-zinc-900 flex flex-col min-h-dvh transition-colors">
        <SessionProvider>
          <SessionValidator />
          <LayoutContent>{children}</LayoutContent>
        </SessionProvider>
      </body>
    </html>
  );
}
