'use client';
import { newUuid } from "@/lib/uuid";
import { apiFetch } from "@/lib/api/client";

import { useState, useEffect, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Eye, EyeOff, Lock, Loader2, CheckCircle, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import {
  AuthBrand,
  AuthCard,
  AuthLayout,
  authIconButtonClass,
  authInputClass,
  authPrimaryButtonClass,
} from '../_components/AuthShell';

function ResetPasswordForm() {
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
          'Idempotency-Key': newUuid(),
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
          <div className="flex flex-col items-center gap-4 text-[var(--cf-gris-texto)]">
            <Loader2 className="h-8 w-8 animate-spin text-[var(--cf-boton)]" />
            <div>
              <p className="text-lg font-semibold text-[var(--cf-tinta)]">Validando enlace...</p>
              <p className="mt-1 text-sm text-[var(--cf-gris-texto)]">Estamos comprobando la solicitud.</p>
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
          <h1 className="text-2xl font-semibold text-[var(--cf-tinta)]">Enlace invalido o expirado</h1>
          <p className="mt-2 text-sm text-[var(--cf-gris-texto)]">
            El enlace de restablecimiento ya no es valido o ha sido utilizado. Solicita uno nuevo para continuar.
          </p>
          <button
            type="button"
            onClick={() => router.push('/auth/forgot-password')}
            className={`${authPrimaryButtonClass} mt-6`}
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
          <h1 className="text-2xl font-semibold text-[var(--cf-tinta)]">Contrasena restablecida</h1>
          <p className="mt-2 text-sm text-[var(--cf-gris-texto)]">
            Tu contrasena ha sido actualizada exitosamente. Te redirigiremos al inicio de sesion en unos instantes.
          </p>
          <div className="mt-6 flex items-center justify-center gap-2 text-[var(--cf-gris-texto)]">
            <Loader2 className="h-5 w-5 animate-spin text-[var(--cf-boton)]" />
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
          <AuthBrand />
          <h1 className="mb-2 text-2xl font-semibold text-[var(--cf-tinta)]">Restablece tu contrasena</h1>
          <p className="text-sm text-[var(--cf-gris-texto)]">
            Ingresa una nueva contrasena segura. Debe tener al menos 8 caracteres.
          </p>
        </div>

        <form className="space-y-5" onSubmit={handleSubmit}>
          <div className="space-y-2">
            <label htmlFor="password" className="text-sm font-semibold text-[var(--cf-tinta)]">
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
                className={`${authInputClass} pr-12`}
                required
                disabled={isLoading}
                minLength={8}
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                className={authIconButtonClass}
                disabled={isLoading}
                tabIndex={-1}
              >
                {showPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
              </button>
            </div>
          </div>

          <div className="space-y-2">
            <label htmlFor="confirmPassword" className="text-sm font-semibold text-[var(--cf-tinta)]">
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
                className={`${authInputClass} pr-12`}
                required
                disabled={isLoading}
                minLength={8}
              />
              <button
                type="button"
                onClick={() => setShowConfirmPassword((prev) => !prev)}
                className={authIconButtonClass}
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
                <p className="flex items-center gap-2 text-[var(--cf-boton)]">
                  <XCircle className="h-4 w-4" />
                  Las contrasenas no coinciden
                </p>
              )}
            </div>
          )}

          <button
            type="submit"
            disabled={isLoading || formData.password !== formData.confirmPassword}
            className={`${authPrimaryButtonClass}`}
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
            <div className="flex flex-col items-center gap-3 text-[var(--cf-gris-texto)]">
              <Loader2 className="h-8 w-8 animate-spin text-[var(--cf-boton)]" />
              <p className="text-sm font-medium text-[var(--cf-tinta)]">Cargando...</p>
              <p className="text-xs text-[var(--cf-gris-texto)]">Preparando el formulario</p>
            </div>
          </AuthCard>
        </AuthLayout>
      }
    >
      <ResetPasswordForm />
    </Suspense>
  );
}
