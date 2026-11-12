'use client';
import { newUuid } from "@/lib/uuid";
import { apiFetch } from "@/lib/api/client";

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Mail, Loader2, ArrowLeft, CheckCircle } from 'lucide-react';
import { toast } from 'sonner';
import {
  AuthBrand,
  AuthCard,
  AuthLayout,
  authInputClass,
  authPrimaryButtonClass,
} from '../_components/AuthShell';

export default function ForgotPasswordPage() {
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
          'Idempotency-Key': newUuid(),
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
    } catch {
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
              <AuthBrand />
              <h1 className="mb-2 text-2xl font-semibold tracking-tight text-[var(--cf-tinta)]">¿Olvidaste tu contraseña?</h1>
              <p className="text-sm leading-6 text-[var(--cf-gris-texto)]">
                Ingresa tu correo institucional y te enviaremos un enlace para restablecerla.
              </p>
            </div>

            <form className="space-y-5" onSubmit={handleSubmit}>
              <div className="space-y-2">
                <label htmlFor="email" className="text-sm font-semibold text-[var(--cf-tinta)]">
                  Correo institucional
                </label>
                <input
                  type="email"
                  name="email"
                  id="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className={`${authInputClass}`}
                  placeholder="correo@institucion.cl"
                  required
                  disabled={isLoading}
                />
              </div>

              <button
                type="submit"
                disabled={isLoading}
                className={`${authPrimaryButtonClass}`}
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
                  className="inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-lg text-sm font-semibold text-[var(--cf-boton)] transition hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--cf-boton)]"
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
              <h1 className="text-2xl font-semibold text-[var(--cf-tinta)]">Correo enviado</h1>
              <p className="mt-2 text-sm text-[var(--cf-gris-texto)]">
                Enviamos un enlace de restablecimiento a <span className="font-semibold text-[var(--cf-tinta)]">{email}</span>. Revisa tu bandeja de entrada y sigue las instrucciones.
              </p>
            </div>
            <button
              type="button"
              onClick={() => router.push('/auth/login')}
              className={`${authPrimaryButtonClass}`}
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
