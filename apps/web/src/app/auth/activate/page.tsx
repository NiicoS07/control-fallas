'use client';
import { newUuid } from "@/lib/uuid";
import { apiFetch } from "@/lib/api/client";

import { useState, useEffect, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Eye, EyeOff, CheckCircle2, AlertCircle, Loader2, Lock } from 'lucide-react';
import { toast } from 'sonner';
import {
  AuthBrand,
  AuthCard,
  AuthLayout,
  authIconButtonClass,
  authInputClass,
  authPrimaryButtonClass,
} from '../_components/AuthShell';
import { validatePassword } from '@/lib/auth/password';

function RequirementItem({ text, complete }: { text: string; complete: boolean }) {
  return (
    <li className="flex items-center gap-2">
      {complete ? (
        <CheckCircle2 className="h-4 w-4 text-green-600" />
      ) : (
        <div className="h-4 w-4 rounded-full border-2 border-[var(--cf-borde)]" />
      )}
      <span className={complete ? 'text-green-700' : 'text-[var(--cf-gris-texto)]'}>{text}</span>
    </li>
  );
}

function ActivateContent() {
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
          'Idempotency-Key': newUuid(),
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
          <div className="flex flex-col items-center gap-3 text-[var(--cf-gris-texto)]">
            <Loader2 className="h-8 w-8 animate-spin text-[var(--cf-boton)]" />
            <p className="text-sm font-medium text-[var(--cf-tinta)]">Verificando token...</p>
            <p className="text-xs text-[var(--cf-gris-texto)]">Esto tomara solo un momento</p>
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
          <h1 className="text-2xl font-semibold text-[var(--cf-tinta)]">Error de activacion</h1>
          <p className="mt-2 text-sm text-[var(--cf-gris-texto)]">{errorMessage}</p>
          <button
            type="button"
            onClick={() => router.push('/auth/login')}
            className={`${authPrimaryButtonClass} mt-6`}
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
          <h1 className="text-2xl font-semibold text-[var(--cf-tinta)]">Cuenta activada</h1>
          <p className="mt-2 text-sm text-[var(--cf-gris-texto)]">
            Tu cuenta esta lista. Te redirigiremos al inicio de sesion en segundos.
          </p>
          <div className="mt-6 flex items-center justify-center gap-2 text-[var(--cf-gris-texto)]">
            <Loader2 className="h-5 w-5 animate-spin text-[var(--cf-boton)]" />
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
          <AuthBrand />
          <h1 className="mb-2 text-2xl font-semibold text-[var(--cf-tinta)]">Activa tu cuenta</h1>
          <p className="text-sm text-[var(--cf-gris-texto)]">
            Crea una contrasena segura para comenzar a utilizar el sistema de control de fallas.
          </p>
        </div>

        <form className="space-y-5" onSubmit={handleSubmit}>
          <div className="space-y-2">
            <label htmlFor="password" className="text-sm font-semibold text-[var(--cf-tinta)]">
              Nueva contrasena
            </label>
            <div className="relative">
              <Lock className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--cf-gris-texto)]" />
              <input
                id="password"
                type={showPassword ? 'text' : 'password'}
                value={formData.password}
                onChange={(e) => handlePasswordChange(e.target.value)}
                className={`${authInputClass} pl-10 pr-12`}
                placeholder="********"
                disabled={isSubmitting}
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                className={authIconButtonClass}
              >
                {showPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
              </button>
            </div>
          </div>

          <div className="rounded-2xl border border-[var(--cf-borde)] bg-[var(--cf-fondo)] p-4">
            <p className="text-sm font-semibold text-[var(--cf-tinta)] mb-2">Requisitos de la contrasena</p>
            <ul className="space-y-1 text-sm">
              {requirements.map((req) => (
                <RequirementItem key={req.text} text={req.text} complete={req.complete} />
              ))}
            </ul>
          </div>

          <div className="space-y-2">
            <label htmlFor="confirmPassword" className="text-sm font-semibold text-[var(--cf-tinta)]">
              Confirmar contrasena
            </label>
            <div className="relative">
              <Lock className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--cf-gris-texto)]" />
              <input
                id="confirmPassword"
                type={showConfirmPassword ? 'text' : 'password'}
                value={formData.confirmPassword}
                onChange={(e) => setFormData((prev) => ({ ...prev, confirmPassword: e.target.value }))}
                className={`${authInputClass} pl-10 pr-12`}
                placeholder="********"
                disabled={isSubmitting}
              />
              <button
                type="button"
                onClick={() => setShowConfirmPassword((prev) => !prev)}
                className={authIconButtonClass}
              >
                {showConfirmPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
              </button>
            </div>
            {formData.confirmPassword && formData.password !== formData.confirmPassword && (
              <p className="flex items-center gap-2 text-sm text-[var(--cf-boton)]">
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
            className={`${authPrimaryButtonClass}`}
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
            <div className="flex flex-col items-center gap-3 text-[var(--cf-gris-texto)]">
              <Loader2 className="h-8 w-8 animate-spin text-[var(--cf-boton)]" />
              <p className="text-sm font-medium text-[var(--cf-tinta)]">Cargando activacion...</p>
            </div>
          </AuthCard>
        </AuthLayout>
      }
    >
      <ActivateContent />
    </Suspense>
  );
}
