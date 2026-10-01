'use client';
import { apiFetch } from "@/lib/api/client";

import { useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { Mail, Loader2, ArrowLeft, CheckCircle, Wrench } from 'lucide-react';
import { toast } from 'sonner';
import { useBranding } from '@/contexts/BrandingContext';

function AuthLayout({ children }: { children: ReactNode }) {
  const branding = useBranding();
  return (
    <section className="min-h-screen bg-gradient-to-br from-gray-50 via-white to-gray-100 dark:bg-zinc-900 dark:from-zinc-950 dark:via-zinc-900 dark:to-zinc-900">
      <div className="grid min-h-screen lg:grid-cols-[1.15fr_0.85fr]">
        <div className="relative hidden overflow-hidden bg-gradient-to-br from-[var(--brand-primary)] to-[var(--brand-accent)] lg:block">
          <div className="absolute inset-0 bg-gradient-to-t from-black/40 via-black/10 to-transparent" />
        </div>

        <div className="flex flex-col items-center justify-center px-4 py-12 sm:px-6 lg:px-12">
          <div className="mb-10 w-full max-w-md overflow-hidden rounded-3xl border border-gray-200 bg-gray-900/70 text-white shadow-lg backdrop-blur dark:border-zinc-800 dark:bg-zinc-900/70 lg:hidden">
            <div className="relative h-48 w-full bg-gradient-to-br from-[var(--brand-primary)] to-[var(--brand-accent)] sm:h-56" />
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
                <div className="flex h-10 w-10 items-center justify-center overflow-hidden rounded-full border border-[var(--brand-primary)]/30 bg-white shadow-sm dark:border-[var(--brand-primary)]/60 dark:bg-zinc-900">
                  <Wrench className="h-5 w-5 text-[var(--brand-primary)]" aria-hidden="true" />
                </div>
                <div className="text-left">
                  <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[var(--brand-primary)] dark:text-[var(--brand-accent)]">{branding.displayName}</p>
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
                  className="w-full rounded-2xl border border-gray-200 bg-gray-50 px-4 py-3 text-sm font-medium text-gray-900 placeholder:text-gray-400 shadow-sm transition focus:border-[var(--brand-primary)] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)]/20 disabled:opacity-60 dark:border-zinc-700 dark:bg-zinc-900 dark:text-gray-100 dark:placeholder:text-zinc-500 dark:focus:border-[var(--brand-accent)] dark:focus:bg-transparent dark:focus:ring-[var(--brand-accent)]/20"
                  placeholder="correo@institucion.cl"
                  required
                  disabled={isLoading}
                />
              </div>

              <button
                type="submit"
                disabled={isLoading}
                className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-[var(--brand-primary)] to-[var(--brand-accent)] px-4 py-3 text-base font-semibold text-white shadow-lg shadow-[var(--brand-primary)]/30 transition hover:from-[var(--brand-accent)] hover:to-[var(--brand-accent)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)]/40 focus:ring-offset-2 focus:ring-offset-white disabled:cursor-not-allowed disabled:opacity-60 dark:shadow-[var(--brand-accent)]/40 dark:focus:ring-offset-zinc-900"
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
                className="inline-flex w-full items-center justify-center gap-2 text-sm font-semibold text-[var(--brand-primary)] transition hover:text-[var(--brand-accent)] dark:text-[var(--brand-accent)] dark:hover:text-[var(--brand-accent)]"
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
              className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-[var(--brand-primary)] to-[var(--brand-accent)] px-4 py-3 text-sm font-semibold text-white shadow-lg shadow-[var(--brand-primary)]/30 transition hover:from-[var(--brand-accent)] hover:to-[var(--brand-accent)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)]/40 focus:ring-offset-2 focus:ring-offset-white dark:shadow-[var(--brand-accent)]/40 dark:focus:ring-offset-zinc-900"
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
