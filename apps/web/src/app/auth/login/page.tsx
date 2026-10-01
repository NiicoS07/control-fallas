'use client';

import { useState, useEffect, Suspense, FormEvent } from 'react';
import { getSession, signIn } from 'next-auth/react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Eye, EyeOff, Loader2 } from 'lucide-react';
import Image from 'next/image';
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
    <section className="min-h-screen bg-[var(--cf-fondo)] text-[var(--cf-tinta)]">
      <div className="grid min-h-screen lg:grid-cols-[1.15fr_0.85fr]">
        {/* Panel de marca: azul profundo en tema claro, fondo oscuro en tema oscuro */}
        <div className="relative hidden items-center justify-center bg-[var(--cf-azul-profundo)] lg:flex dark:bg-[var(--cf-superficie)]">
          <Image
            src="/brand/simbolo/simbolo-sobre-azul.svg"
            alt=""
            width={192}
            height={192}
            priority
            unoptimized
            className="block dark:hidden"
          />
          <Image
            src="/brand/simbolo/simbolo-sobre-oscuro.svg"
            alt=""
            width={192}
            height={192}
            priority
            unoptimized
            className="hidden dark:block"
          />
        </div>

        <div className="flex flex-col items-center justify-center px-4 py-12 sm:px-6 lg:px-12">
          <div className="w-full max-w-md space-y-8">
            <div className="rounded-3xl border border-[var(--cf-borde)] bg-[var(--cf-superficie)] p-8 shadow-xl">
              <div className="mb-8 text-center">
                <div className="mb-6 flex justify-center">
                  <Image
                    src="/brand/imagotipo/imagotipo-original-con-descriptor.svg"
                    alt="Control de Fallas — Gestión de incidencias en laboratorios"
                    width={280}
                    height={60}
                    priority
                    unoptimized
                    className="block h-auto w-[280px] max-w-full dark:hidden"
                  />
                  <Image
                    src="/brand/imagotipo/imagotipo-sobre-oscuro-con-descriptor.svg"
                    alt="Control de Fallas — Gestión de incidencias en laboratorios"
                    width={280}
                    height={60}
                    priority
                    unoptimized
                    className="hidden h-auto w-[280px] max-w-full dark:block"
                  />
                </div>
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
                    className="w-full rounded-2xl border border-[var(--cf-borde)] bg-[var(--cf-fondo)] px-4 py-3 text-sm font-medium text-[var(--cf-tinta)] placeholder:text-[var(--cf-gris-texto)] shadow-sm transition focus:border-[var(--cf-boton)] focus:outline-none focus:ring-2 focus:ring-[var(--cf-boton)]/25 disabled:opacity-60"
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
                      className="w-full rounded-2xl border border-[var(--cf-borde)] bg-[var(--cf-fondo)] px-4 py-3 pr-12 text-sm font-medium text-[var(--cf-tinta)] placeholder:text-[var(--cf-gris-texto)] shadow-sm transition focus:border-[var(--cf-boton)] focus:outline-none focus:ring-2 focus:ring-[var(--cf-boton)]/25 disabled:opacity-60"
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
                      className="absolute inset-y-0 right-3 inline-flex items-center justify-center px-2 text-[var(--cf-gris-texto)] transition hover:text-[var(--cf-tinta)]"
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
                  className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-[var(--cf-boton)] px-4 py-3 text-base font-semibold text-[var(--cf-boton-texto)] shadow-lg transition hover:brightness-110 focus:outline-none focus:ring-2 focus:ring-[var(--cf-boton)]/40 focus:ring-offset-2 focus:ring-offset-[var(--cf-superficie)] disabled:cursor-not-allowed disabled:opacity-60"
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
            </div>

            <p className="text-center text-sm text-[var(--cf-gris-texto)]">
              © {new Date().getFullYear()} Control de Fallas. Todos los derechos reservados
            </p>
          </div>
        </div>
      </div>
    </section>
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
