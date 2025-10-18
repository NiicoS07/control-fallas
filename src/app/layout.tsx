import "./globals.css";
import "flowbite";
import Image from "next/image";
import Navbar from "./components/navbar";

export const metadata = {
  title: "Control de Fallas",
  description: "Prototipo con Next.js + Tailwind + Flowbite",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es">
      {/* 👇 flex-col y min-h-screen permiten que el footer quede abajo */}
      <body className="bg-slate-50 flex flex-col min-h-dvh">

        {/* NAVBAR */}
        <Navbar />

        {/* CONTENIDO: flex-grow empuja el footer hacia abajo */}
        <main className="flex-1 w-full max-w-screen-xl mx-auto px-4 sm:px-6 py-6 pt-20 sm:pt-24 md:pt-28 lg:pt-24">
          {children}
        </main>

        {/* FOOTER */}
        <footer className="w-full bg-zinc-800 mt-auto shadow px-4 sm:px-6 lg:px-8 py-6">
          <div className="sm:flex sm:items-center sm:justify-between">
            <p className="mb-4 text-sm text-center text-red-100 sm:mb-0">
              © {new Date().getFullYear()} Inacap · Control de Fallas. Todos los derechos reservados.
            </p>
            <div className="flex justify-center items-center space-x-3">
              <a
                target="_blank"
                href="https://www.inacap.cl"
                className="text-red-100 hover:text-white transition p-2 rounded-lg hover:bg-red-600"
              >
                <span className="sr-only">Inacap</span>
                <Image
                  className="h-6 w-auto"
                  src="/logos/logo_inacap.png"
                  alt="Logo Inacap"
                  width={512}
                  height={512}
                />
              </a>
              <a
                href="https://github.com/NiicoS07/control-fallas"
                target="_blank"
                className="text-red-100 hover:text-white transition p-2 rounded-lg hover:bg-slate-700"
              >
                <span className="sr-only">GitHub</span>
                <svg
                  className="w-5 h-5"
                  fill="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    fillRule="evenodd"
                    d="M12 2C6.48 2 2 6.58 2 12.25c0 4.5 2.87 8.32 6.84 9.67.5.1.68-.22.68-.48 0-.24-.01-.87-.01-1.7-2.78.62-3.37-1.38-3.37-1.38-.45-1.17-1.1-1.48-1.1-1.48-.9-.63.07-.62.07-.62 1 .07 1.53 1.06 1.53 1.06.89 1.56 2.34 1.11 2.91.85.09-.66.35-1.11.63-1.37-2.22-.26-4.56-1.14-4.56-5.08 0-1.12.39-2.04 1.04-2.76-.1-.26-.45-1.3.1-2.7 0 0 .84-.27 2.75 1.05a9.38 9.38 0 0 1 5 0c1.91-1.32 2.75-1.05 2.75-1.05.55 1.4.2 2.44.1 2.7.65.72 1.04 1.64 1.04 2.76 0 3.95-2.34 4.81-4.57 5.07.36.31.68.92.68 1.85 0 1.34-.01 2.42-.01 2.75 0 .26.18.58.69.48A10.22 10.22 0 0 0 22 12.25C22 6.58 17.52 2 12 2Z"
                    clipRule="evenodd"
                  />
                </svg>
              </a>
            </div>
          </div>
        </footer>

      </body>
    </html>
  );
}
