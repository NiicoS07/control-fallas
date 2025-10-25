'use client';

import { useState, useEffect, Suspense } from 'react';
import { signIn } from 'next-auth/react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Eye, EyeOff, Lock, Mail, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import Image from 'next/image';

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const rawCallbackUrl = searchParams.get('callbackUrl') || '/inicio';
  // Si el callbackUrl es '/', redirigir a '/inicio' directamente
  const callbackUrl = rawCallbackUrl === '/' ? '/inicio' : rawCallbackUrl;

  const [formData, setFormData] = useState({
    email: '',
    password: '',
  });
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [rememberMe, setRememberMe] = useState(false);

  // Cargar email guardado si existe
  useEffect(() => {
    const savedEmail = localStorage.getItem('rememberedEmail');
    if (savedEmail) {
      setFormData((prev) => ({ ...prev, email: savedEmail }));
      setRememberMe(true);
    }
  }, []);

  // Redirigir si ya tiene sesión activa (solo al montar el componente)
  useEffect(() => {
    const checkSession = async () => {
      try {
        const response = await fetch('/api/auth/session');
        const session = await response.json();

        if (session && session.user) {
          console.log('✅ Sesión activa detectada, redirigiendo a:', callbackUrl);
          window.location.href = callbackUrl;
        }
      } catch (error) {
        console.error('Error verificando sesión:', error);
      }
    };

    checkSession();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []); // Solo ejecutar al montar, no cuando cambie callbackUrl

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();

    // Prevenir múltiples envíos
    if (isLoading) {
      console.log('Ya se está procesando un login, ignorando...');
      return;
    }

    // Obtener valores directamente del formulario para evitar problemas con autocomplete
    const form = e.currentTarget;
    const emailInput = form.elements.namedItem('email') as HTMLInputElement;
    const passwordInput = form.elements.namedItem('password') as HTMLInputElement;

    const email = emailInput?.value || formData.email;
    const password = passwordInput?.value || formData.password;

    console.log('📧 Email:', email);
    console.log('🔑 Password length:', password?.length || 0);

    if (!email || !password) {
      toast.error('Por favor completa todos los campos');
      return;
    }

    setIsLoading(true);

    try {
      // Guardar o eliminar email según "Recordarme" ANTES del signIn
      if (rememberMe) {
        localStorage.setItem('rememberedEmail', email);
      } else {
        localStorage.removeItem('rememberedEmail');
      }

      console.log('🚀 Iniciando signIn...');

      // Usar signIn con redirect false para control manual
      const result = await signIn('credentials', {
        email: email,
        password: password,
        redirect: false,
      });

      console.log('✅ Resultado completo de signIn:', JSON.stringify(result, null, 2));

      if (result?.error) {
        // Error en autenticación
        console.error('❌ Error en login:', result.error);
        toast.error(result.error);
        setIsLoading(false);
      } else if (result?.ok) {
        // Éxito
        console.log('✅ Login exitoso, redirigiendo a:', callbackUrl);
        toast.success('¡Bienvenido!');

        // Esperar a que las cookies se establezcan
        await new Promise(resolve => setTimeout(resolve, 500));

        // Verificar que la sesión existe antes de redirigir
        const sessionCheck = await fetch('/api/auth/session');
        const session = await sessionCheck.json();

        console.log('🔍 Verificando sesión antes de redirigir:', session);

        if (session && session.user) {
          // Sesión confirmada, redirigir
          console.log('✅ Sesión confirmada, redirigiendo a:', callbackUrl);
          window.location.href = callbackUrl;
        } else {
          // Sesión no encontrada, recargar la página
          console.log('⚠️ Sesión no encontrada, recargando página...');
          window.location.reload();
        }
      } else {
        console.error('⚠️ Respuesta inesperada:', result);
        toast.error('Error desconocido al iniciar sesión');
        setIsLoading(false);
      }
    } catch (error) {
      console.error('💥 Error durante el login:', error);
      toast.error('Error al iniciar sesión. Por favor intenta de nuevo.');
      setIsLoading(false);
    }
  };

  return (
    <section className="bg-gray-50 dark:bg-gray-900">
      <div className="flex flex-col items-center justify-center px-6 py-8 mx-auto md:h-screen lg:py-0">
        {/* Logo y título superior */}
        <a href="#" className="flex items-center mb-6 text-2xl font-semibold text-gray-900 dark:text-white">
          <img
            className="w-10 h-10 mr-3"
            src="/logos/logo_inacap_v2.png"
            alt="Logo Inacap"
          />
          Sistema de Control de Fallas
        </a>

        {/* Card del formulario */}
        <div className="w-full bg-white rounded-lg shadow dark:border md:mt-0 sm:max-w-md xl:p-0 dark:bg-gray-800 dark:border-gray-700">
          <div className="p-6 space-y-4 md:space-y-6 sm:p-8">
            <h1 className="text-xl font-bold leading-tight tracking-tight text-gray-900 md:text-2xl dark:text-white">
              Inicia sesión en tu cuenta
            </h1>

            <form className="space-y-4 md:space-y-6" onSubmit={handleSubmit}>
              {/* Email */}
              <div>
                <label
                  htmlFor="email"
                  className="block mb-2 text-sm font-medium text-gray-900 dark:text-white"
                >
                  Correo Electrónico
                </label>
                <input
                  type="email"
                  name="email"
                  id="email"
                  autoComplete="email"
                  value={formData.email}
                  onChange={(e) => setFormData((prev) => ({ ...prev, email: e.target.value }))}
                  className="bg-gray-50 border border-gray-300 text-gray-900 rounded-lg focus:ring-red-600 focus:border-red-600 block w-full p-2.5 dark:bg-gray-700 dark:border-gray-600 placeholder-gray-400 dark:placeholder-gray-400 dark:text-white dark:focus:ring-red-500 dark:focus:border-red-500"
                  placeholder="correo@inacap.cl"
                  required
                  disabled={isLoading}
                />
              </div>

              {/* Password */}
              <div>
                <label
                  htmlFor="password"
                  className="block mb-2 text-sm font-medium text-gray-900 dark:text-white"
                >
                  Contraseña
                </label>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    name="password"
                    id="password"
                    autoComplete="current-password"
                    value={formData.password}
                    onChange={(e) => setFormData((prev) => ({ ...prev, password: e.target.value }))}
                    className="bg-gray-50 border border-gray-300 text-gray-900 rounded-lg focus:ring-red-600 focus:border-red-600 block w-full p-2.5 pr-10 dark:bg-gray-700 dark:border-gray-600 dark:text-white dark:focus:ring-red-500 dark:focus:border-red-500"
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
                    className="absolute inset-y-0 right-0 pr-3 flex items-center text-gray-400 hover:text-gray-600 dark:hover:text-gray-300"
                    disabled={isLoading}
                    tabIndex={-1}
                  >
                    {showPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
                  </button>
                </div>
              </div>

              {/* Recordarme y Olvidé contraseña */}
              <div className="flex items-center justify-between">
                <div className="flex items-start">
                  <div className="flex items-center h-5">
                    <input
                      id="remember"
                      aria-describedby="remember"
                      type="checkbox"
                      checked={rememberMe}
                      onChange={(e) => setRememberMe(e.target.checked)}
                      className="w-4 h-4 border border-gray-300 rounded bg-gray-50 focus:ring-3 focus:ring-red-300 dark:bg-gray-700 dark:border-gray-600 dark:focus:ring-red-600 dark:ring-offset-gray-800"
                      disabled={isLoading}
                    />
                  </div>
                  <div className="ml-3 text-sm">
                    <label htmlFor="remember" className="text-gray-500 dark:text-gray-300">
                      Recordarme
                    </label>
                  </div>
                </div>
                <a
                  href="/auth/forgot-password"
                  className="text-sm font-medium text-red-600 hover:underline dark:text-red-500"
                >
                  ¿Olvidaste tu contraseña?
                </a>
              </div>

              {/* Botón de submit */}
              <button
                type="submit"
                disabled={isLoading}
                className="w-full text-white bg-red-600 hover:bg-red-700 focus:ring-4 focus:outline-none focus:ring-red-300 font-medium rounded-lg text-sm px-5 py-2.5 text-center dark:bg-red-600 dark:hover:bg-red-700 dark:focus:ring-red-800 disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
              >
                {isLoading ? (
                  <>
                    <Loader2 className="w-5 h-5 animate-spin" />
                    Iniciando sesión...
                  </>
                ) : (
                  'Iniciar Sesión'
                )}
              </button>
            </form>
          </div>
        </div>

        {/* Footer */}
        <p className="mt-8 text-sm text-gray-500 dark:text-gray-400">
          © {new Date().getFullYear()} Inacap. Todos los derechos reservados
        </p>
      </div>
    </section>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={
      <div className="flex items-center justify-center min-h-screen">
        <Loader2 className="w-8 h-8 animate-spin text-red-600" />
      </div>
    }>
      <LoginForm />
    </Suspense>
  );
}
