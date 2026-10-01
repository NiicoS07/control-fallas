'use client';

import { useState, useEffect, Suspense, FormEvent } from 'react';
import { getSession, signIn } from 'next-auth/react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Eye, EyeOff, Loader2 } from 'lucide-react';
import { AuthBrand, AuthCard, AuthLayout, authIconButtonClass, authInputClass, authPrimaryButtonClass } from '../_components/AuthShell';
import { toast } from 'sonner';

// SUPERADMIN is a platform identity (tenantId null) and must never land on a
// tenant-scoped route; every other role always carries a tenantSlug once
// authenticated.
function postLoginRedirect(session: Awaited<ReturnType<typeof getSession>>): string {
  const user = session?.user as any;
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

    if (!email || !password) {
      toast.error('Por favor completa todos los campos');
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

        toast.error(errorMessage);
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

      toast.error('Error inesperado al iniciar sesión');
      setIsLoading(false);
    } catch (error) {
      console.error('Error en login:', error);
      toast.error('Error al conectar con el servidor');
      setIsLoading(false);
    }
  };

  return (
    <AuthLayout>
    <AuthCard>
      <div className="mb-8 text-center">
        <AuthBrand />
        <h1 className="text-3xl font-semibold text-[var(--cf-tinta)]">Inicia sesión</h1>
        <p className="mt-2 text-sm text-[var(--cf-gris-texto)]">
          Usa tu correo para ingresar al sistema de control de fallas.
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
            autoComplete="email"
            value={formData.email}
            onChange={(e) => setFormData((prev) => ({ ...prev, email: e.target.value }))}
            className={authInputClass}
            placeholder="correo@institucion.cl"
            required
            disabled={isLoading}
          />
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between text-sm font-semibold text-[var(--cf-tinta)]">
            <label htmlFor="password">Contraseña</label>
            <button
              type="button"
              className="text-xs font-semibold text-[var(--cf-boton)] hover:underline"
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
              onChange={(e) => setFormData((prev) => ({ ...prev, password: e.target.value }))}
              className={`${authInputClass} pr-12`}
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
              tabIndex={-1}
              aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
            >
              {showPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
            </button>
          </div>
        </div>

        <div className="flex items-center justify-between text-sm">
          <label className="inline-flex items-center gap-2 text-[var(--cf-gris-texto)]">
            <input
              id="remember"
              type="checkbox"
              checked={rememberMe}
              onChange={(e) => setRememberMe(e.target.checked)}
              className="h-4 w-4 rounded border-[var(--cf-borde)] accent-[var(--cf-boton)] focus:ring-[var(--cf-boton)]"
              disabled={isLoading}
            />
            Recordarme en este equipo
          </label>
        </div>

        <button
          type="submit"
          disabled={isLoading}
          className={authPrimaryButtonClass}
        >
          {isLoading ? (
            <>
              <Loader2 className="h-5 w-5 animate-spin" />
              Validando credenciales...
            </>
          ) : (
            'Ingresar'
          )}
        </button>
      </form>
    </AuthCard>
    </AuthLayout>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center">
          <Loader2 className="h-8 w-8 animate-spin text-[var(--cf-boton)]" />
        </div>
      }
    >
      <LoginForm />
    </Suspense>
  );
}
