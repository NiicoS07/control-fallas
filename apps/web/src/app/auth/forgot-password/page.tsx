'use client';
import { apiFetch } from "@/lib/api/client";

import { useState, type ReactNode } from 'react';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import { Mail, Loader2, ArrowLeft, CheckCircle } from 'lucide-react';
import { toast } from 'sonner';
import { useBranding } from '@/contexts/BrandingContext';

function AuthLayout({ children }: { children: ReactNode }) {
  const branding = useBranding();
  return (
    <section className="min-h-screen bg-gradient-to-br from-gray-50 via-white to-gray-100 dark:bg-zinc-900 dark:from-zinc-950 dark:via-zinc-900 dark:to-zinc-900">
      <div className="grid min-h-screen lg:grid-cols-[1.15fr_0.85fr]">
        <div className="relative hidden overflow-hidden lg:block">
          <Image
            src="/imagenes/fondo_inacap.jpg"
            alt="Campus Inacap"
            fill
            priority
            sizes="(max-width: 1024px) 0px, 60vw"
            className="object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/55 to-black/35" />
        </div>

        <div className="flex flex-col items-center justify-center px-4 py-12 sm:px-6 lg:px-12">
          <div className="mb-10 w-full max-w-md overflow-hidden rounded-3xl border border-gray-200 bg-gray-900/70 text-white shadow-lg backdrop-blur dark:border-zinc-800 dark:bg-zinc-900/70 lg:hidden">
            <div className="relative h-48 w-full sm:h-56">
              <Image
                src="/imagenes/fondo_inacap.jpg"
                alt="Campus Inacap"
                fill
                sizes="100vw"
                className="object-cover"
              />
              <div className="absolute inset-0 bg-black/55" />
            </div>
          </div>

          <div className="w-full max-w-md space-y-8">
            {children}
            <p className="text-center text-sm text-gray-400 dark:text-gray-500">
              &copy; {new Date().getFullYear()} {branding.displayName}. Todos los derechos reservados
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}

const cardBaseClasses =
  'rounded-3xl border border-gray-100 bg-white/90 p-8 shadow-xl backdrop-blur dark:border-zinc-800 dark:bg-zinc-900/90';

function AuthCard({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={className ? `${cardBaseClasses} ${className}` : cardBaseClasses}>{children}</div>;
}

export default function ForgotPasswordPage() {
  const branding = useBranding();
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [emailSent, setEmailSent] = useState(false);

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();

    if (!email) {
      toast.error('Por favor ingresa tu correo electronico');
      return;
    }

    setIsLoading(true);

    try {
      const response = await apiFetch('/api/auth/forgot-password', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': crypto.randomUUID(),
        },
        body: JSON.stringify({ email }),
      });

      const data = await response.json();

      if (response.ok) {
        setEmailSent(true);
        toast.success('Correo enviado', {
          description: 'Revisa tu bandeja de entrada para restablecer tu contrasena',
        });
      } else {
        toast.error('Error', {
          description: data.error || 'No se pudo enviar el correo',
        });
      }
    } catch (error) {
      toast.error('Error inesperado', {
        description: 'Por favor, intenta de nuevo mas tarde',
      });
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <AuthLayout>
      <AuthCard>
        {!emailSent ? (
          <>
            <div className="mb-8 text-center">
              <div className="mb-4 flex items-center justify-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center overflow-hidden border border-red-200 bg-white shadow-sm dark:border-red-500/70 dark:bg-zinc-900">
                  <Image
                    src="/imagenes/inacap_logo_simbolo.png"
                    alt="Logo Inacap"
                    width={40}
                    height={40}
                    className="h-full w-full object-cover"
                  />
                </div>
                <div className="text-left">
                  <p className="text-xs font-semibold uppercase tracking-[0.2em] text-red-600 dark:text-red-400">{branding.displayName}</p>
                  <h1 className="text-2xl font-semibold text-gray-900 dark:text-gray-50">Olvidaste tu contrasena?</h1>
                </div>
              </div>
              <p className="text-sm text-gray-500 dark:text-gray-400">
                Ingresa tu correo institucional y enviaremos un enlace para restablecer tu contrasena.
              </p>
            </div>

            <form className="space-y-5" onSubmit={handleSubmit}>
              <div className="space-y-2">
                <label htmlFor="email" className="text-sm font-semibold text-gray-700 dark:text-gray-200">
                  Correo institucional
                </label>
                <input
                  type="email"
                  name="email"
                  id="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full rounded-2xl border border-gray-200 bg-gray-50 px-4 py-3 text-sm font-medium text-gray-900 placeholder:text-gray-400 shadow-sm transition focus:border-red-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-red-500/20 disabled:opacity-60 dark:border-zinc-700 dark:bg-zinc-900 dark:text-gray-100 dark:placeholder:text-zinc-500 dark:focus:border-red-400 dark:focus:bg-transparent dark:focus:ring-red-400/20"
                  placeholder="nombre.apellido@inacap.cl"
                  required
                  disabled={isLoading}
                />
              </div>

              <button
                type="submit"
                disabled={isLoading}
                className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-red-600 to-red-500 px-4 py-3 text-base font-semibold text-white shadow-lg shadow-red-500/30 transition hover:from-red-500 hover:to-red-500 focus:outline-none focus:ring-2 focus:ring-red-500/40 focus:ring-offset-2 focus:ring-offset-white disabled:cursor-not-allowed disabled:opacity-60 dark:shadow-red-900/40 dark:focus:ring-offset-zinc-900"
              >
                {isLoading ? (
                  <>
                    <Loader2 className="h-5 w-5 animate-spin" />
                    Enviando...
                  </>
                ) : (
                  <>
                    <Mail className="h-5 w-5" />
                    Enviar enlace de restablecimiento
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => router.push('/auth/login')}
                className="inline-flex w-full items-center justify-center gap-2 text-sm font-semibold text-red-600 transition hover:text-red-500 dark:text-red-400 dark:hover:text-red-300"
              >
                <ArrowLeft className="h-4 w-4" />
                Volver al inicio de sesion
              </button>
            </form>
          </>
        ) : (
          <div className="space-y-6 text-center">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-green-100 dark:bg-green-950/50">
              <CheckCircle className="h-7 w-7 text-green-600 dark:text-green-300" />
            </div>
            <div>
              <h1 className="text-2xl font-semibold text-gray-900 dark:text-gray-50">Correo enviado</h1>
              <p className="mt-2 text-sm text-gray-500 dark:text-gray-400">
                Enviamos un enlace de restablecimiento a <span className="font-semibold text-gray-900 dark:text-gray-50">{email}</span>. Revisa tu bandeja de entrada y sigue las instrucciones.
              </p>
            </div>
            <button
              type="button"
              onClick={() => router.push('/auth/login')}
              className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-red-600 to-red-500 px-4 py-3 text-sm font-semibold text-white shadow-lg shadow-red-500/30 transition hover:from-red-500 hover:to-red-500 focus:outline-none focus:ring-2 focus:ring-red-500/40 focus:ring-offset-2 focus:ring-offset-white dark:shadow-red-900/40 dark:focus:ring-offset-zinc-900"
            >
              <ArrowLeft className="h-4 w-4" />
              Volver al inicio de sesion
            </button>
          </div>
        )}
      </AuthCard>
    </AuthLayout>
  );
}
