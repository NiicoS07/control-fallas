'use client';

import { useState, useEffect, Suspense, FormEvent } from 'react';
import { getSession, signIn } from 'next-auth/react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Eye, EyeOff, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import Image from 'next/image';
import { useBranding } from '@/contexts/BrandingContext';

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
  const branding = useBranding();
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
            <div className="rounded-3xl border border-gray-100 bg-white/90 p-8 shadow-xl backdrop-blur dark:border-zinc-800 dark:bg-zinc-900/90">
              <div className="mb-8 text-center">
                <div className="mb-4 flex items-center justify-center gap-3">
                  <div className="flex h-9 w-9 items-center justify-center overflow-hidden  border-red-200 bg-white shadow-sm dark:border-red-500/70 dark:bg-zinc-900">
                    <Image
                      src="/imagenes/inacap_logo_simbolo.png"
                      alt="Logo Inacap"
                      width={42}
                      height={42}
                      className="h-full w-full object-cover"
                    />
                  </div>
                  <h1 className="text-3xl font-semibold text-gray-900 dark:text-gray-50">Inicia sesión</h1>
                </div>
                <p className="mt-2 text-sm text-gray-500 dark:text-gray-400">
                  Usa tu correo para ingresar al sistema de control de fallas.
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
                    autoComplete="email"
                    value={formData.email}
                    onChange={(e) => setFormData((prev) => ({ ...prev, email: e.target.value }))}
                    className="w-full rounded-2xl border border-gray-200 bg-gray-50 px-4 py-3 text-sm font-medium text-gray-900 placeholder:text-gray-400 shadow-sm transition focus:border-red-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-red-500/20 disabled:opacity-60 dark:border-zinc-700 dark:bg-zinc-900 dark:text-gray-100 dark:placeholder:text-zinc-500 dark:focus:border-red-400 dark:focus:bg-transparent dark:focus:ring-red-400/20"
                    placeholder="nombre.apellido@inacap.cl"
                    required
                    disabled={isLoading}
                  />
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between text-sm font-semibold text-gray-700 dark:text-gray-200">
                    <label htmlFor="password">Contraseña</label>
                    <button
                      type="button"
                      className="text-xs font-semibold text-red-600 hover:text-red-500 dark:text-red-400 dark:hover:text-red-300"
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
                      className="w-full rounded-2xl border border-gray-200 bg-gray-50 px-4 py-3 pr-12 text-sm font-medium text-gray-900 placeholder:text-gray-400 shadow-sm transition focus:border-red-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-red-500/20 disabled:opacity-60 dark:border-zinc-700 dark:bg-zinc-900 dark:text-gray-100 dark:placeholder:text-zinc-500 dark:focus:border-red-400 dark:focus:bg-transparent dark:focus:ring-red-400/20"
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
                      className="absolute inset-y-0 right-3 inline-flex items-center justify-center px-2 text-gray-400 transition hover:text-gray-700 dark:text-gray-500 dark:hover:text-gray-200"
                      disabled={isLoading}
                      tabIndex={-1}
                    >
                      {showPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
                    </button>
                  </div>
                </div>

                <div className="flex items-center justify-between text-sm">
                  <label className="inline-flex items-center gap-2 text-gray-600 dark:text-gray-300">
                    <input
                      id="remember"
                      type="checkbox"
                      checked={rememberMe}
                      onChange={(e) => setRememberMe(e.target.checked)}
                    className="h-4 w-4 rounded border-gray-300 text-red-600 focus:ring-red-500 dark:border-zinc-600 dark:bg-zinc-900"
                      disabled={isLoading}
                    />
                    Recordarme en este equipo
                  </label>
                </div>

                <button
                  type="submit"
                  disabled={isLoading}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-red-600 to-red-500 px-4 py-3 text-base font-semibold text-white shadow-lg shadow-red-500/30 transition hover:from-red-500 hover:to-red-500 focus:outline-none focus:ring-2 focus:ring-red-500/40 focus:ring-offset-2 focus:ring-offset-white disabled:cursor-not-allowed disabled:opacity-60 dark:shadow-red-900/40 dark:focus:ring-offset-zinc-900"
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

            <p className="text-center text-sm text-gray-400">
              © {new Date().getFullYear()} {branding.displayName}. Todos los derechos reservados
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
          <Loader2 className="h-8 w-8 animate-spin text-red-600" />
        </div>
      }
    >
      <LoginForm />
    </Suspense>
  );
}
