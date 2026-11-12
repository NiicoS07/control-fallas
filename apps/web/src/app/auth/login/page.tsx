'use client';

import { useState, useEffect, Suspense, FormEvent } from 'react';
import { getSession, signIn } from 'next-auth/react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Eye, EyeOff } from 'lucide-react';
import { AuthBrand, AuthCard, AuthLayout, AuthFormSkeleton, authIconButtonClass, authInputClass } from '../_components/AuthShell';
import { toast } from 'sonner';
import { Boton } from '@/components/ui/Boton';
import { CampoFormulario } from '@/components/ui/CampoFormulario';

// SUPERADMIN is a platform identity (tenantId null) and must never land on a
// tenant-scoped route; every other role always carries a tenantSlug once
// authenticated.
function postLoginRedirect(session: Awaited<ReturnType<typeof getSession>>): string {
  const user = session?.user as
    | (NonNullable<typeof session>['user'] & { rol?: string; tenantSlug?: string | null })
    | undefined;
  if (user?.rol === 'SUPERADMIN') return '/platform';
  const tenantSlug = user?.tenantSlug as string | null | undefined;
  return tenantSlug ? `/${tenantSlug}` : '/inicio';
}

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const rawCallbackUrl = searchParams.get('callbackUrl') || '/inicio';
  const callbackUrl = rawCallbackUrl === '/' ? '/inicio' : rawCallbackUrl;

  const [formData, setFormData] = useState({
    email: '',
    password: '',
  });
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [rememberMe, setRememberMe] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<{ email?: string; password?: string }>({});

  useEffect(() => {
    const savedEmail = localStorage.getItem('rememberedEmail');
    if (savedEmail) {
      setFormData((prev) => ({ ...prev, email: savedEmail }));
      setRememberMe(true);
    }
  }, []);

  // Middleware already redirects most authenticated visits away from
  // /auth/login, but it resolves the target role-agnostically (see
  // middleware.ts); this resolves the same session role-aware so a
  // SUPERADMIN never falls through to /inicio or a tenant /admin layout.
  useEffect(() => {
    let cancelled = false;
    getSession().then((session) => {
      if (cancelled || !session?.user) return;
      window.location.href = postLoginRedirect(session);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();

    if (isLoading) {
      return;
    }

    const form = e.currentTarget;
    const emailInput = form.elements.namedItem('email') as HTMLInputElement;
    const passwordInput = form.elements.namedItem('password') as HTMLInputElement;

    const email = emailInput?.value || formData.email;
    const password = passwordInput?.value || formData.password;

    const emailError = !email
      ? 'Ingresa tu correo institucional.'
      : emailInput && !emailInput.validity.valid
        ? 'Ingresa un correo institucional válido.'
        : undefined;
    const nextErrors = {
      ...(emailError ? { email: emailError } : {}),
      ...(password ? {} : { password: 'Ingresa tu contraseña.' }),
    };
    setFieldErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      return;
    }

    if (rememberMe) {
      localStorage.setItem('rememberedEmail', email);
    } else {
      localStorage.removeItem('rememberedEmail');
    }

    setIsLoading(true);

    try {
      const result = await signIn('credentials', {
        email,
        password,
        redirect: false,
        callbackUrl: callbackUrl === '/' ? '/inicio' : callbackUrl,
      });

      if (result?.error) {
        let errorMessage = 'Correo o contraseña incorrectos';
        if (result.error === 'ACCOUNT_DEACTIVATED') {
          errorMessage = 'Esta cuenta ha sido desactivada';
        } else if (result.error === 'ACCOUNT_UNVERIFIED') {
          errorMessage = 'Debes activar tu cuenta antes de iniciar sesión. Revisa tu email.';
        } else if (result.error === 'TENANT_INACTIVE') {
          errorMessage = 'La institución asociada a esta cuenta está inactiva';
        }

        setFieldErrors({ password: errorMessage });
        setIsLoading(false);
        return;
      }

      if (result?.ok) {
        toast.success('¡Bienvenido!');
        await new Promise((resolve) => setTimeout(resolve, 300));
        const authenticatedSession = await getSession();
        window.location.href = postLoginRedirect(authenticatedSession);
        return;
      }

      setFieldErrors({ password: 'No se pudo iniciar sesión. Inténtalo nuevamente.' });
      setIsLoading(false);
    } catch (error) {
      console.error('Error en login:', error);
      setFieldErrors({ password: 'No se pudo conectar. Revisa tu conexión e inténtalo nuevamente.' });
      setIsLoading(false);
    }
  };

  return (
    <AuthLayout>
      <AuthCard>
        <div className="mb-7 text-left">
          <AuthBrand />
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--cf-tinta)] sm:text-3xl">
            Inicia sesión
          </h1>
          <p className="mt-2 max-w-sm text-sm leading-6 text-[var(--cf-gris-texto)]">
            Usa tu correo para ingresar al sistema de control de fallas.
          </p>
        </div>

        <form className="space-y-5" onSubmit={handleSubmit} noValidate>
          <CampoFormulario etiqueta="Correo institucional" id="email" error={fieldErrors.email}>
            <input
              type="email"
              name="email"
              id="email"
              autoComplete="email"
              value={formData.email}
              onChange={(e) => {
                setFormData((prev) => ({ ...prev, email: e.target.value }));
                setFieldErrors((previous) => ({ ...previous, email: undefined }));
              }}
              className={`${authInputClass} ${fieldErrors.email ? 'border-red-600 focus:border-red-600 focus:ring-red-600/25' : ''}`}
              placeholder="correo@institucion.cl"
              required
              disabled={isLoading}
            />
          </CampoFormulario>

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-3 text-sm font-semibold text-[var(--cf-tinta)]">
              <label htmlFor="password">Contraseña</label>
              <button
                type="button"
                className="inline-flex min-h-11 shrink-0 items-center rounded-sm text-xs font-semibold text-[var(--cf-boton)] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--cf-boton)]"
                onClick={() => router.push('/auth/forgot-password')}
              >
                ¿Olvidaste tu contraseña?
              </button>
            </div>
            <div className="relative">
              <input
                type={showPassword ? 'text' : 'password'}
                name="password"
                id="password"
                autoComplete="current-password"
                value={formData.password}
                onChange={(e) => {
                  setFormData((prev) => ({ ...prev, password: e.target.value }));
                  setFieldErrors((previous) => ({ ...previous, password: undefined }));
                }}
                className={`${authInputClass} pr-12 ${fieldErrors.password ? 'border-red-600 focus:border-red-600 focus:ring-red-600/25' : ''}`}
                required
                disabled={isLoading}
              />
              <button
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setShowPassword(!showPassword);
                }}
                className={authIconButtonClass}
                disabled={isLoading}
                aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
              >
                {showPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
              </button>
            </div>
            {fieldErrors.password && (
              <p className="text-sm text-red-700 dark:text-red-300" role="alert">
                {fieldErrors.password}
              </p>
            )}
          </div>

          <div className="flex items-center justify-between text-sm">
            <label className="inline-flex min-h-11 items-center gap-2 text-[var(--cf-gris-texto)]">
              <input
                id="remember"
                type="checkbox"
                checked={rememberMe}
                onChange={(e) => setRememberMe(e.target.checked)}
                className="h-5 w-5 rounded border-[var(--cf-borde)] accent-[var(--cf-boton)] focus:ring-[var(--cf-boton)]"
                disabled={isLoading}
              />
              Recordarme en este equipo
            </label>
          </div>

          <Boton
            type="submit"
            disabled={isLoading}
            className="min-h-12 w-full rounded-lg text-base font-semibold"
            cargando={isLoading}
            textoCargando="Validando credenciales..."
          >
            Ingresar
          </Boton>
        </form>
      </AuthCard>
    </AuthLayout>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<AuthFormSkeleton />}>
      <LoginForm />
    </Suspense>
  );
}
