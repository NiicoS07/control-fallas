import React, { useState } from 'react';
import { Settings, Eye, EyeOff, Fingerprint, LogIn } from 'lucide-react';
import { getApiUrl } from '../config/api';
import ServerConfigModal from '../components/ServerConfigModal';

interface LoginScreenProps {
  onLogin: (user: any) => void;
}

function LoginScreen({ onLogin }: LoginScreenProps) {
  const [formData, setFormData] = useState({
    username: '',
    password: '',
  });
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showServerConfig, setShowServerConfig] = useState(false);
  const [apiUrl, setApiUrlState] = useState(getApiUrl());

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setIsLoading(true);

    try {
      const response = await fetch(`${apiUrl}/api/auth/login-desktop`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': crypto.randomUUID(),
        },
        body: JSON.stringify({
          username: formData.username,
          password: formData.password,
        }),
      });

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.error?.message || 'Error al iniciar sesión');
      }

      const data = await response.json();

      const userData = {
        id: data.data.credential.id,
        username: data.data.credential.username,
        descripcion: data.data.credential.descripcion,
        equiposAsignados: data.data.credential.equiposAsignados,
        token: data.data.session.accessToken,
        sessionId: data.data.session.sessionId,
        authEpoch: data.data.session.authEpoch,
        tenantSlug: data.data.tenantSlug,
        type: 'DESKTOP_CREDENTIAL',
      };

      console.log('Login exitoso:', userData.username);
      onLogin(userData);
    } catch (err: any) {
      console.error('Error en login:', err);
      setError(err.message || 'No fue posible iniciar sesión. Revisa tus credenciales o la red.');
      setIsLoading(false);
    }
  };

  function handleServerConfigSave() {
    setApiUrlState(getApiUrl());
    setShowServerConfig(false);
  }

  return (
    <section className="relative min-h-screen w-full overflow-hidden bg-gray-100">
      <div className="absolute inset-0">
        <div className="absolute inset-0 bg-gradient-to-br from-gray-100 via-white to-gray-200" />
        <div className="pointer-events-none absolute -top-28 left-1/4 h-96 w-96 rounded-full bg-red-400/15 blur-3xl" />
        <div className="pointer-events-none absolute bottom-[-20%] right-1/5 h-[28rem] w-[28rem] rounded-full bg-red-300/10 blur-3xl" />
      </div>

      <div className="relative z-10 mx-auto flex min-h-screen w-full max-w-6xl flex-col items-center justify-center px-6 py-16">
        <button
          onClick={() => setShowServerConfig(true)}
          className="absolute right-6 top-6 inline-flex items-center gap-2 rounded-full border border-gray-200 bg-white px-4 py-2 text-sm font-medium text-gray-600 shadow-md transition hover:bg-gray-50 hover:text-red-600"
          title="Configurar servidor"
        >
          <Settings className="h-4 w-4" />
          Servidor
        </button>

        <div className="grid w-full max-w-5xl gap-8 lg:grid-cols-[1.05fr_0.95fr]">
          <div className="flex h-full flex-col justify-between rounded-3xl border border-gray-200 bg-white/85 p-8 text-gray-700 shadow-xl">
            <div>
              <span className="inline-flex items-center gap-2 rounded-full border border-red-100 bg-red-50 px-3 py-1 text-xs font-semibold uppercase tracking-[0.2em] text-red-600">
                <Fingerprint className="h-4 w-4" />
                Inacap
              </span>
              <h1 className="mt-6 text-3xl font-semibold leading-tight text-gray-900 lg:text-4xl">
                Controla el estado de tu laboratorio sin perder tiempo.
              </h1>
              <p className="mt-4 text-sm leading-relaxed text-gray-600">
                Accede con tu credencial docente para gestionar incidentes, conocer la salud de los
                equipos asignados y reportar fallas en segundos.
              </p>
            </div>

            <div className="mt-8 space-y-4 text-sm text-gray-600">
              <div className="flex items-start gap-3 rounded-2xl border border-gray-200 bg-white/80 px-4 py-3 shadow-sm">
                <div className="mt-1 h-2 w-2 rounded-full bg-red-400" />
                <div>
                  <p className="font-semibold text-gray-800">Sincronización en tiempo real</p>
                  <p className="text-gray-500">
                    Los cambios se reflejan al instante desde el servidor institucional.
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3 rounded-2xl border border-gray-200 bg-white/80 px-4 py-3 shadow-sm">
                <div className="mt-1 h-2 w-2 rounded-full bg-red-400" />
                <div>
                  <p className="font-semibold text-gray-800">Reportes más claros</p>
                  <p className="text-gray-500">
                    Selecciona equipos individuales o múltiples y envía detalles precisos de la falla.
                  </p>
                </div>
              </div>
            </div>
          </div>

          <div className="rounded-3xl border border-gray-200 bg-white p-8 shadow-xl">
            <div className="mb-8">
              <div className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-red-600 to-red-500 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-white shadow-md">
                Acceso docente
              </div>
              <h2 className="mt-4 text-2xl font-semibold text-gray-900">Inicia sesión para continuar</h2>
              <p className="mt-1 text-sm text-gray-500">
                Usa el usuario y clave provistos por el administrador del laboratorio.
              </p>
            </div>

            <form onSubmit={handleSubmit} className="space-y-5">
              <div className="space-y-2">
                <label htmlFor="username" className="text-sm font-medium text-gray-700">
                  Usuario
                </label>
                <input
                  type="text"
                  id="username"
                  value={formData.username}
                  onChange={(e) => setFormData({ ...formData, username: e.target.value })}
                  placeholder="ssu_lab401"
                  required
                  disabled={isLoading}
                  className="w-full rounded-xl border border-gray-200 bg-gray-50 px-4 py-3 text-sm font-medium text-gray-900 placeholder:text-gray-400 shadow-sm transition focus:border-red-500 focus:outline-none focus:ring-2 focus:ring-red-500/30 disabled:opacity-60"
                />
              </div>

              <div className="space-y-2">
                <label htmlFor="password" className="text-sm font-medium text-gray-700">
                  Contraseña
                </label>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    id="password"
                    value={formData.password}
                    onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                    required
                    disabled={isLoading}
                    className="w-full rounded-xl border border-gray-200 bg-gray-50 px-4 py-3 pr-12 text-sm font-medium text-gray-900 placeholder:text-gray-400 shadow-sm transition focus:border-red-500 focus:outline-none focus:ring-2 focus:ring-red-500/30 disabled:opacity-60"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    disabled={isLoading}
                    className="absolute inset-y-0 right-3 inline-flex items-center justify-center rounded-lg px-2 text-gray-500 transition hover:text-gray-700 disabled:opacity-60"
                  >
                    {showPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
                  </button>
                </div>
              </div>

              {error && (
                <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 shadow-sm">
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={isLoading}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-red-600 to-red-500 px-4 py-3 text-sm font-semibold text-white shadow-lg transition hover:from-red-500 hover:to-red-600 focus:outline-none focus:ring-2 focus:ring-red-500/40 focus:ring-offset-2 focus:ring-offset-white disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isLoading ? (
                  <>
                    <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />
                    Validando credenciales...
                  </>
                ) : (
                  <>
                    <LogIn className="h-4 w-4" />
                    Iniciar sesión
                  </>
                )}
              </button>
            </form>

            <div className="mt-6 rounded-2xl border border-gray-200/80 bg-gray-50 px-4 py-3 text-xs text-gray-500 shadow-sm">
              Servidor actual: <span className="font-mono text-gray-700">{apiUrl}</span>
            </div>
          </div>
        </div>

        <p className="mt-12 text-xs text-gray-400">
          {`Copyright ${new Date().getFullYear()} Inacap. Todos los derechos reservados.`}
        </p>
      </div>

      {showServerConfig && (
        <ServerConfigModal
          onClose={() => setShowServerConfig(false)}
          onSave={handleServerConfigSave}
        />
      )}
    </section>
  );
}

export default LoginScreen;
