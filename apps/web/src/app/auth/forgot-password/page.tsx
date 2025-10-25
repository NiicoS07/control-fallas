'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Mail, Loader2, ArrowLeft } from 'lucide-react';
import { toast } from 'sonner';

export default function ForgotPasswordPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [emailSent, setEmailSent] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!email) {
      toast.error('Por favor ingresa tu correo electrónico');
      return;
    }

    setIsLoading(true);

    try {
      const response = await fetch('/api/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });

      const data = await response.json();

      if (response.ok) {
        setEmailSent(true);
        toast.success('Correo enviado', {
          description: 'Revisa tu bandeja de entrada para restablecer tu contraseña',
        });
      } else {
        toast.error('Error', {
          description: data.error || 'No se pudo enviar el correo',
        });
      }
    } catch (error) {
      toast.error('Error inesperado', {
        description: 'Por favor, intenta de nuevo más tarde',
      });
    } finally {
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
            {!emailSent ? (
              <>
                <h1 className="text-xl font-bold leading-tight tracking-tight text-gray-900 md:text-2xl dark:text-white">
                  ¿Olvidaste tu contraseña?
                </h1>
                <p className="text-sm text-gray-500 dark:text-gray-400">
                  Ingresa tu correo electrónico y te enviaremos un enlace para restablecer tu contraseña.
                </p>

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
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="bg-gray-50 border border-gray-300 text-gray-900 rounded-lg focus:ring-red-600 focus:border-red-600 block w-full p-2.5 dark:bg-gray-700 dark:border-gray-600 dark:placeholder-gray-400 dark:text-white dark:focus:ring-red-500 dark:focus:border-red-500"
                      placeholder="correo@inacap.cl"
                      required
                      disabled={isLoading}
                    />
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
                        Enviando...
                      </>
                    ) : (
                      <>
                        <Mail className="w-5 h-5" />
                        Enviar enlace de restablecimiento
                      </>
                    )}
                  </button>

                  {/* Volver al login */}
                  <div className="text-center">
                    <button
                      type="button"
                      onClick={() => router.push('/auth/login')}
                      className="text-sm font-medium text-red-600 hover:underline dark:text-red-500 inline-flex items-center gap-1"
                    >
                      <ArrowLeft className="w-4 h-4" />
                      Volver al inicio de sesión
                    </button>
                  </div>
                </form>
              </>
            ) : (
              <>
                <div className="text-center">
                  <div className="mx-auto flex items-center justify-center h-12 w-12 rounded-full bg-green-100 dark:bg-green-900 mb-4">
                    <Mail className="h-6 w-6 text-green-600 dark:text-green-300" />
                  </div>
                  <h1 className="text-xl font-bold leading-tight tracking-tight text-gray-900 md:text-2xl dark:text-white mb-2">
                    Correo enviado
                  </h1>
                  <p className="text-sm text-gray-500 dark:text-gray-400 mb-6">
                    Hemos enviado un enlace de restablecimiento de contraseña a{' '}
                    <span className="font-medium text-gray-900 dark:text-white">{email}</span>
                  </p>
                  <p className="text-sm text-gray-500 dark:text-gray-400 mb-6">
                    Revisa tu bandeja de entrada y sigue las instrucciones para restablecer tu contraseña.
                  </p>
                  <button
                    type="button"
                    onClick={() => router.push('/auth/login')}
                    className="text-sm font-medium text-red-600 hover:underline dark:text-red-500 inline-flex items-center gap-1"
                  >
                    <ArrowLeft className="w-4 h-4" />
                    Volver al inicio de sesión
                  </button>
                </div>
              </>
            )}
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
