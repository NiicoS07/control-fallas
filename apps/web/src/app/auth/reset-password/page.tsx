'use client';
import { apiFetch } from "@/lib/api/client";

import { useState, useEffect, Suspense, type ReactNode } from 'react';
import Image from 'next/image';
import { useRouter, useSearchParams } from 'next/navigation';
import { Eye, EyeOff, Lock, Loader2, CheckCircle, XCircle } from 'lucide-react';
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

function ResetPasswordForm() {
  const branding = useBranding();
  const router = useRouter();
  const searchParams = useSearchParams();
  const token = searchParams.get('token');

  const [formData, setFormData] = useState({ password: '', confirmPassword: '' });
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isValidating, setIsValidating] = useState(true);
  const [tokenValid, setTokenValid] = useState(false);
  const [resetSuccess, setResetSuccess] = useState(false);

  useEffect(() => {
    if (!token) {
      setIsValidating(false);
      setTokenValid(false);
      return;
    }

    const validateToken = async () => {
      try {
        const response = await apiFetch('/api/auth/validate-reset-token', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token }),
        });

        const payload = await response.json();
        if (response.ok && payload.valid === true) {
          setTokenValid(true);
        } else {
          setTokenValid(false);
          toast.error('Token invalido', {
            description: payload.error || 'El enlace ha expirado o es invalido',
          });
        }
      } catch (error) {
        setTokenValid(false);
        toast.error('Error al validar el token');
      } finally {
        setIsValidating(false);
      }
    };

    validateToken();
  }, [token]);

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();

    if (!formData.password || !formData.confirmPassword) {
      toast.error('Por favor completa todos los campos');
      return;
    }

    if (formData.password.length < 8) {
      toast.error('La contrasena debe tener al menos 8 caracteres');
      return;
    }

    if (formData.password !== formData.confirmPassword) {
      toast.error('Las contrasenas no coinciden');
      return;
    }

    setIsLoading(true);

    try {
      const response = await apiFetch('/api/auth/reset-password', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': crypto.randomUUID(),
        },
        body: JSON.stringify({
          token,
          password: formData.password,
        }),
      });

      const data = await response.json();

      if (response.ok) {
        setResetSuccess(true);
        toast.success('Contrasena actualizada', {
          description: 'Tu contrasena ha sido restablecida exitosamente',
        });

        setTimeout(() => {
          router.push('/auth/login');
        }, 3000);
      } else {
        toast.error('Error', {
          description: data.error || 'No se pudo restablecer la contrasena',
        });
      }
    } catch (error) {
      toast.error('Error inesperado', {
        description: 'Por favor intenta de nuevo mas tarde',
      });
    } finally {
      setIsLoading(false);
    }
  };

  if (isValidating) {
    return (
      <AuthLayout>
        <AuthCard className="text-center">
          <div className="flex flex-col items-center gap-4 text-gray-600 dark:text-gray-300">
            <Loader2 className="h-8 w-8 animate-spin text-red-600" />
            <div>
              <p className="text-lg font-semibold text-gray-900 dark:text-gray-50">Validando enlace...</p>
              <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">Estamos comprobando la solicitud.</p>
            </div>
          </div>
        </AuthCard>
      </AuthLayout>
    );
  }

  if (!token || !tokenValid) {
    return (
      <AuthLayout>
        <AuthCard className="text-center">
          <div className="mx-auto mb-6 flex h-14 w-14 items-center justify-center rounded-full bg-red-100 dark:bg-red-950/60">
            <XCircle className="h-7 w-7 text-red-600 dark:text-red-300" />
          </div>
          <h1 className="text-2xl font-semibold text-gray-900 dark:text-gray-50">Enlace invalido o expirado</h1>
          <p className="mt-2 text-sm text-gray-500 dark:text-gray-400">
            El enlace de restablecimiento ya no es valido o ha sido utilizado. Solicita uno nuevo para continuar.
          </p>
          <button
            type="button"
            onClick={() => router.push('/auth/forgot-password')}
            className="mt-6 inline-flex w-full items-center justify-center rounded-2xl bg-gradient-to-r from-red-600 to-red-500 px-4 py-3 text-sm font-semibold text-white shadow-lg shadow-red-500/30 transition hover:from-red-500 hover:to-red-500 focus:outline-none focus:ring-2 focus:ring-red-500/40 focus:ring-offset-2 focus:ring-offset-white dark:shadow-red-900/40 dark:focus:ring-offset-zinc-900"
          >
            Solicitar nuevo enlace
          </button>
        </AuthCard>
      </AuthLayout>
    );
  }

  if (resetSuccess) {
    return (
      <AuthLayout>
        <AuthCard className="text-center">
          <div className="mx-auto mb-6 flex h-14 w-14 items-center justify-center rounded-full bg-green-100 dark:bg-green-950/50">
            <CheckCircle className="h-7 w-7 text-green-600 dark:text-green-300" />
          </div>
          <h1 className="text-2xl font-semibold text-gray-900 dark:text-gray-50">Contrasena restablecida</h1>
          <p className="mt-2 text-sm text-gray-500 dark:text-gray-400">
            Tu contrasena ha sido actualizada exitosamente. Te redirigiremos al inicio de sesion en unos instantes.
          </p>
          <div className="mt-6 flex items-center justify-center gap-2 text-gray-600 dark:text-gray-300">
            <Loader2 className="h-5 w-5 animate-spin text-red-600" />
            <span className="text-sm font-medium">Redirigiendo...</span>
          </div>
        </AuthCard>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout>
      <AuthCard>
        <div className="mb-8 text-center">
          <div className="mb-4 flex items-center justify-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center overflow-hidden rounded-full border border-red-200 bg-white shadow-sm dark:border-red-500/70 dark:bg-zinc-900">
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
              <h1 className="text-2xl font-semibold text-gray-900 dark:text-gray-50">Restablece tu contrasena</h1>
            </div>
          </div>
          <p className="text-sm text-gray-500 dark:text-gray-400">
            Ingresa una nueva contrasena segura. Debe tener al menos 8 caracteres.
          </p>
        </div>

        <form className="space-y-5" onSubmit={handleSubmit}>
          <div className="space-y-2">
            <label htmlFor="password" className="text-sm font-semibold text-gray-700 dark:text-gray-200">
              Nueva contrasena
            </label>
            <div className="relative">
              <input
                type={showPassword ? 'text' : 'password'}
                name="password"
                id="password"
                value={formData.password}
                onChange={(e) => setFormData((prev) => ({ ...prev, password: e.target.value }))}
                placeholder="********"
                className="w-full rounded-2xl border border-gray-200 bg-gray-50 px-4 py-3 pr-12 text-sm font-medium text-gray-900 placeholder:text-gray-400 shadow-sm transition focus:border-red-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-red-500/20 disabled:opacity-60 dark:border-zinc-700 dark:bg-zinc-900 dark:text-gray-100 dark:placeholder:text-zinc-500 dark:focus:border-red-400 dark:focus:bg-transparent dark:focus:ring-red-400/20"
                required
                disabled={isLoading}
                minLength={8}
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                className="absolute inset-y-0 right-3 inline-flex items-center justify-center px-2 text-gray-400 transition hover:text-gray-700 dark:text-gray-500 dark:hover:text-gray-200"
                disabled={isLoading}
                tabIndex={-1}
              >
                {showPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
              </button>
            </div>
          </div>

          <div className="space-y-2">
            <label htmlFor="confirmPassword" className="text-sm font-semibold text-gray-700 dark:text-gray-200">
              Confirmar contrasena
            </label>
            <div className="relative">
              <input
                type={showConfirmPassword ? 'text' : 'password'}
                name="confirmPassword"
                id="confirmPassword"
                value={formData.confirmPassword}
                onChange={(e) => setFormData((prev) => ({ ...prev, confirmPassword: e.target.value }))}
                placeholder="********"
                className="w-full rounded-2xl border border-gray-200 bg-gray-50 px-4 py-3 pr-12 text-sm font-medium text-gray-900 placeholder:text-gray-400 shadow-sm transition focus:border-red-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-red-500/20 disabled:opacity-60 dark:border-zinc-700 dark:bg-zinc-900 dark:text-gray-100 dark:placeholder:text-zinc-500 dark:focus:border-red-400 dark:focus:bg-transparent dark:focus:ring-red-400/20"
                required
                disabled={isLoading}
                minLength={8}
              />
              <button
                type="button"
                onClick={() => setShowConfirmPassword((prev) => !prev)}
                className="absolute inset-y-0 right-3 inline-flex items-center justify-center px-2 text-gray-400 transition hover:text-gray-700 dark:text-gray-500 dark:hover:text-gray-200"
                disabled={isLoading}
                tabIndex={-1}
              >
                {showConfirmPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
              </button>
            </div>
          </div>

          {formData.confirmPassword && (
            <div className="text-sm">
              {formData.password === formData.confirmPassword ? (
                <p className="flex items-center gap-2 text-green-600 dark:text-green-400">
                  <CheckCircle className="h-4 w-4" />
                  Las contrasenas coinciden
                </p>
              ) : (
                <p className="flex items-center gap-2 text-red-600 dark:text-red-400">
                  <XCircle className="h-4 w-4" />
                  Las contrasenas no coinciden
                </p>
              )}
            </div>
          )}

          <button
            type="submit"
            disabled={isLoading || formData.password !== formData.confirmPassword}
            className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-red-600 to-red-500 px-4 py-3 text-base font-semibold text-white shadow-lg shadow-red-500/30 transition hover:from-red-500 hover:to-red-500 focus:outline-none focus:ring-2 focus:ring-red-500/40 focus:ring-offset-2 focus:ring-offset-white disabled:cursor-not-allowed disabled:opacity-60 dark:shadow-red-900/40 dark:focus:ring-offset-zinc-900"
          >
            {isLoading ? (
              <>
                <Loader2 className="h-5 w-5 animate-spin" />
                Restableciendo...
              </>
            ) : (
              <>
                <Lock className="h-5 w-5" />
                Restablecer contrasena
              </>
            )}
          </button>
        </form>
      </AuthCard>
    </AuthLayout>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense
      fallback={
        <AuthLayout>
          <AuthCard className="text-center">
            <div className="flex flex-col items-center gap-3 text-gray-600 dark:text-gray-300">
              <Loader2 className="h-8 w-8 animate-spin text-red-600" />
              <p className="text-sm font-medium text-gray-900 dark:text-gray-50">Cargando...</p>
              <p className="text-xs text-gray-500 dark:text-gray-400">Preparando el formulario</p>
            </div>
          </AuthCard>
        </AuthLayout>
      }
    >
      <ResetPasswordForm />
    </Suspense>
  );
}
