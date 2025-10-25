import "./globals.css";
import "flowbite";
import LayoutContent from "./components/LayoutContent";
import SessionProvider from "@/components/providers/SessionProvider";

export const metadata = {
  title: "Control de Fallas",
  description: "Prototipo con Next.js + Tailwind + Flowbite",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es">
      <body className="bg-slate-50 flex flex-col min-h-dvh">
        <SessionProvider>
          <LayoutContent>{children}</LayoutContent>
        </SessionProvider>
      </body>
    </html>
  );
}
