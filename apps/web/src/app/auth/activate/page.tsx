'use client';
import { apiFetch } from "@/lib/api/client";

import { useState, useEffect, Suspense, type ReactNode } from 'react';
import Image from 'next/image';
import { useRouter, useSearchParams } from 'next/navigation';
import { Eye, EyeOff, CheckCircle2, AlertCircle, Loader2, Lock } from 'lucide-react';
import { toast } from 'sonner';
import { useBranding } from '@/contexts/BrandingContext';
import { validatePassword } from '@/lib/auth/password';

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

function RequirementItem({ text, complete }: { text: string; complete: boolean }) {
  return (
    <li className="flex items-center gap-2">
      {complete ? (
        <CheckCircle2 className="h-4 w-4 text-green-600" />
      ) : (
        <div className="h-4 w-4 rounded-full border-2 border-gray-300" />
      )}
      <span className={complete ? 'text-green-700' : 'text-gray-600'}>{text}</span>
    </li>
  );
}

function ActivateContent() {
  const branding = useBranding();
  const router = useRouter();
  const searchParams = useSearchParams();
  const token = searchParams.get('token');

  const [step, setStep] = useState<'loading' | 'form' | 'success' | 'error'>('loading');
  const [errorMessage, setErrorMessage] = useState('');
  const [formData, setFormData] = useState({ password: '', confirmPassword: '' });
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [passwordStrength, setPasswordStrength] = useState<{ valid: boolean; errors: string[] }>({
    valid: false,
    errors: [],
  });

  useEffect(() => {
    if (!token) {
      setStep('error');
      setErrorMessage('Token de activacion no valido');
      return;
    }

    const verifyToken = async () => {
      try {
        const response = await apiFetch('/api/auth/verify-token', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token }),
        });

        const data = await response.json();
        if (response.ok && data.valid === true) {
          setStep('form');
        } else {
          setStep('error');
          setErrorMessage(data.error || 'Token invalido o expirado');
        }
      } catch (error) {
        setStep('error');
        setErrorMessage('Error al verificar el token');
      }
    };

    verifyToken();
  }, [token]);

  const handlePasswordChange = (password: string) => {
    setFormData((prev) => ({ ...prev, password }));
    const validation = validatePassword(password);
    setPasswordStrength(validation);
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();

    if (!passwordStrength.valid) {
      toast.error('Contrasena invalida', {
        description: 'Por favor cumple con todos los requisitos',
      });
      return;
    }

    if (formData.password !== formData.confirmPassword) {
      toast.error('Las contrasenas no coinciden');
      return;
    }

    setIsSubmitting(true);

    try {
      const response = await apiFetch('/api/auth/activate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': crypto.randomUUID(),
        },
        body: JSON.stringify({ token, password: formData.password }),
      });

      const data = await response.json();

      if (response.ok) {
        setStep('success');
        toast.success('Cuenta activada exitosamente');
        setTimeout(() => {
          router.push('/auth/login');
        }, 3000);
      } else {
        toast.error('Error al activar la cuenta', {
          description: data.error,
        });
      }
    } catch (error) {
      toast.error('Error inesperado', {
        description: 'Por favor intenta nuevamente',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  if (step === 'loading') {
    return (
      <AuthLayout>
        <AuthCard className="text-center">
          <div className="flex flex-col items-center gap-3 text-gray-600 dark:text-gray-300">
            <Loader2 className="h-8 w-8 animate-spin text-red-600" />
            <p className="text-sm font-medium text-gray-900 dark:text-gray-50">Verificando token...</p>
            <p className="text-xs text-gray-500 dark:text-gray-400">Esto tomara solo un momento</p>
          </div>
        </AuthCard>
      </AuthLayout>
    );
  }

  if (step === 'error') {
    return (
      <AuthLayout>
        <AuthCard className="text-center">
          <div className="mx-auto mb-6 flex h-16 w-16 items-center justify-center rounded-full bg-red-100 dark:bg-red-950/60">
            <AlertCircle className="h-8 w-8 text-red-600 dark:text-red-300" />
          </div>
          <h1 className="text-2xl font-semibold text-gray-900 dark:text-gray-50">Error de activacion</h1>
          <p className="mt-2 text-sm text-gray-500 dark:text-gray-400">{errorMessage}</p>
          <button
            type="button"
            onClick={() => router.push('/auth/login')}
            className="mt-6 inline-flex w-full items-center justify-center rounded-2xl bg-gradient-to-r from-red-600 to-red-500 px-4 py-3 text-sm font-semibold text-white shadow-lg shadow-red-500/30 transition hover:from-red-500 hover:to-red-500 focus:outline-none focus:ring-2 focus:ring-red-500/40 focus:ring-offset-2 focus:ring-offset-white dark:shadow-red-900/40 dark:focus:ring-offset-zinc-900"
          >
            Volver al login
          </button>
        </AuthCard>
      </AuthLayout>
    );
  }

  if (step === 'success') {
    return (
      <AuthLayout>
        <AuthCard className="text-center">
          <div className="mx-auto mb-6 flex h-16 w-16 items-center justify-center rounded-full bg-green-100 dark:bg-green-950/50">
            <CheckCircle2 className="h-8 w-8 text-green-600 dark:text-green-300" />
          </div>
          <h1 className="text-2xl font-semibold text-gray-900 dark:text-gray-50">Cuenta activada</h1>
          <p className="mt-2 text-sm text-gray-500 dark:text-gray-400">
            Tu cuenta esta lista. Te redirigiremos al inicio de sesion en segundos.
          </p>
          <div className="mt-6 flex items-center justify-center gap-2 text-gray-600 dark:text-gray-300">
            <Loader2 className="h-5 w-5 animate-spin text-red-600" />
            <span className="text-sm font-medium">Preparando redireccion...</span>
          </div>
        </AuthCard>
      </AuthLayout>
    );
  }

  const requirements = [
    { text: "Minimo 8 caracteres", complete: formData.password.length >= 8 },
    { text: "Una letra mayuscula", complete: /[A-Z]/.test(formData.password) },
    { text: "Una letra minuscula", complete: /[a-z]/.test(formData.password) },
    { text: "Un numero", complete: /[0-9]/.test(formData.password) },
    { text: "Un caracter especial", complete: /[!@#$%^&*()_+\-=[\]{};':\"\\|,.<>/?]/.test(formData.password) },
  ];

  return (
    <AuthLayout>
      <AuthCard>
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
              <h1 className="text-2xl font-semibold text-gray-900 dark:text-gray-50">Activa tu cuenta</h1>
            </div>
          </div>
          <p className="text-sm text-gray-500 dark:text-gray-400">
            Crea una contrasena segura para comenzar a utilizar el sistema de control de fallas.
          </p>
        </div>

        <form className="space-y-5" onSubmit={handleSubmit}>
          <div className="space-y-2">
            <label htmlFor="password" className="text-sm font-semibold text-gray-700 dark:text-gray-200">
              Nueva contrasena
            </label>
            <div className="relative">
              <Lock className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
              <input
                id="password"
                type={showPassword ? 'text' : 'password'}
                value={formData.password}
                onChange={(e) => handlePasswordChange(e.target.value)}
                className="w-full rounded-2xl border border-gray-200 bg-gray-50 px-4 py-3 pl-10 pr-12 text-sm font-medium text-gray-900 placeholder:text-gray-400 shadow-sm transition focus:border-red-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-red-500/20 disabled:opacity-60 dark:border-zinc-700 dark:bg-zinc-900 dark:text-gray-100 dark:placeholder:text-zinc-500 dark:focus:border-red-400 dark:focus:bg-transparent dark:focus:ring-red-400/20"
                placeholder="********"
                disabled={isSubmitting}
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                className="absolute inset-y-0 right-3 inline-flex items-center justify-center px-2 text-gray-400 transition hover:text-gray-700 dark:text-gray-500 dark:hover:text-gray-200"
              >
                {showPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
              </button>
            </div>
          </div>

          <div className="rounded-2xl border border-gray-100 bg-gray-50/80 p-4 shadow-inner dark:border-zinc-700 dark:bg-zinc-900/70">
            <p className="text-sm font-semibold text-gray-700 dark:text-gray-200 mb-2">Requisitos de la contrasena</p>
            <ul className="space-y-1 text-sm">
              {requirements.map((req) => (
                <RequirementItem key={req.text} text={req.text} complete={req.complete} />
              ))}
            </ul>
          </div>

          <div className="space-y-2">
            <label htmlFor="confirmPassword" className="text-sm font-semibold text-gray-700 dark:text-gray-200">
              Confirmar contrasena
            </label>
            <div className="relative">
              <Lock className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
              <input
                id="confirmPassword"
                type={showConfirmPassword ? 'text' : 'password'}
                value={formData.confirmPassword}
                onChange={(e) => setFormData((prev) => ({ ...prev, confirmPassword: e.target.value }))}
                className="w-full rounded-2xl border border-gray-200 bg-gray-50 px-4 py-3 pl-10 pr-12 text-sm font-medium text-gray-900 placeholder:text-gray-400 shadow-sm transition focus:border-red-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-red-500/20 disabled:opacity-60 dark:border-zinc-700 dark:bg-zinc-900 dark:text-gray-100 dark:placeholder:text-zinc-500 dark:focus:border-red-400 dark:focus:bg-transparent dark:focus:ring-red-400/20"
                placeholder="********"
                disabled={isSubmitting}
              />
              <button
                type="button"
                onClick={() => setShowConfirmPassword((prev) => !prev)}
                className="absolute inset-y-0 right-3 inline-flex items-center justify-center px-2 text-gray-400 transition hover:text-gray-700 dark:text-gray-500 dark:hover:text-gray-200"
              >
                {showConfirmPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
              </button>
            </div>
            {formData.confirmPassword && formData.password !== formData.confirmPassword && (
              <p className="flex items-center gap-2 text-sm text-red-600 dark:text-red-400">
                <AlertCircle className="h-4 w-4" />
                Las contrasenas no coinciden
              </p>
            )}
          </div>

          <button
            type="submit"
            disabled={
              isSubmitting || !passwordStrength.valid || formData.password !== formData.confirmPassword
            }
            className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-red-600 to-red-500 px-4 py-3 text-base font-semibold text-white shadow-lg shadow-red-500/30 transition hover:from-red-500 hover:to-red-500 focus:outline-none focus:ring-2 focus:ring-red-500/40 focus:ring-offset-2 focus:ring-offset-white disabled:cursor-not-allowed disabled:opacity-60 dark:shadow-red-900/40 dark:focus:ring-offset-zinc-900"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="h-5 w-5 animate-spin" />
                Activando cuenta...
              </>
            ) : (
              <>
                <CheckCircle2 className="h-5 w-5" />
                Activar cuenta
              </>
            )}
          </button>
        </form>
      </AuthCard>
    </AuthLayout>
  );
}

export default function ActivatePage() {
  return (
    <Suspense
      fallback={
        <AuthLayout>
          <AuthCard className="text-center">
            <div className="flex flex-col items-center gap-3 text-gray-600 dark:text-gray-300">
              <Loader2 className="h-8 w-8 animate-spin text-red-600" />
              <p className="text-sm font-medium text-gray-900 dark:text-gray-50">Cargando activacion...</p>
            </div>
          </AuthCard>
        </AuthLayout>
      }
    >
      <ActivateContent />
    </Suspense>
  );
}
