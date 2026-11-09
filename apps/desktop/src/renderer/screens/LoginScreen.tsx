import React, { useEffect, useState } from 'react';
import { Eye, EyeOff, LogIn, Settings } from 'lucide-react';
import ControlFallasSymbol from '../components/ControlFallasSymbol';
import ServerConfigModal, { type ServerConfigSnapshot } from '../components/ServerConfigModal';
import { invoke } from '../lib/ipc';
import { describirErrorLogin } from '../lib/loginErrors';
import type { Branding } from '../App';

interface LoginScreenProps {
  onLogin: (user: any) => void;
  notice?: string | null;
  branding?: Branding | null;
}

function LoginScreen({ onLogin, notice, branding }: LoginScreenProps) {
  // El login es global: siempre marca genérica. La de la institución solo se
  // muestra en el aviso de institución suspendida (marca guardada).
  const brandName = 'Control de Fallas';
  const tenantName = branding?.displayName || 'Institución';
  const [formData, setFormData] = useState({
    username: '',
    password: '',
  });
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [serverUrl, setServerUrl] = useState<string | null>(null);
  const [showServerConfig, setShowServerConfig] = useState(false);

  useEffect(() => {
    invoke<ServerConfigSnapshot>('config.server.get')
      .then(snapshot => setServerUrl(snapshot.url))
      .catch(() => setServerUrl(null));
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setIsLoading(true);

    try {
      const userData: any = await invoke('auth.desktopLogin', {
        body: {
          username: formData.username,
          password: formData.password,
        },
      });

      console.log('Login exitoso:', userData.username);
      onLogin(userData);
    } catch (err: any) {
      console.error('Error en login:', err);
      setError(describirErrorLogin(err));
      setIsLoading(false);
    }
  };

  return (
    <section className="relative min-h-screen w-full overflow-hidden bg-gray-100">
      <div className="absolute inset-0">
        <div className="absolute inset-0 bg-gradient-to-br from-gray-100 via-white to-gray-200" />
        <div className="pointer-events-none absolute -top-28 left-1/4 h-96 w-96 rounded-full bg-[#9CC3F5]/25 blur-3xl" />
        <div className="pointer-events-none absolute bottom-[-20%] right-1/5 h-[28rem] w-[28rem] rounded-full bg-[#2F5FB8]/10 blur-3xl" />
      </div>

      <button
        type="button"
        onClick={() => setShowServerConfig(true)}
        className="absolute right-6 top-6 z-20 inline-flex items-center gap-2 rounded-xl border border-gray-200 bg-white/80 px-3 py-2 text-xs font-semibold text-gray-600 shadow-sm transition hover:border-gray-300 hover:text-gray-800"
      >
        <Settings className="h-4 w-4" />
        Servidor
      </button>

      <div className="relative z-10 mx-auto flex min-h-screen w-full max-w-6xl flex-col items-center justify-center px-6 py-16">

        <div className="grid w-full max-w-5xl gap-8 lg:grid-cols-[1.05fr_0.95fr]">
          <div className="flex h-full flex-col justify-between rounded-3xl border border-gray-200 bg-white/85 p-8 text-gray-700 shadow-xl">
            <div>
              <div className="flex items-center gap-3">
                <ControlFallasSymbol className="h-12 w-12" />
                <div>
                  <p className="text-lg font-semibold text-[#0F1F3D]">{brandName}</p>
                  <p className="text-xs text-[#5B6B66]">Gestión de incidencias en laboratorios</p>
                </div>
              </div>
              <h1 className="mt-6 text-3xl font-semibold leading-tight text-gray-900 lg:text-4xl">
                Controla el estado de tu laboratorio sin perder tiempo.
              </h1>
              <p className="mt-4 text-sm leading-relaxed text-gray-600">
                Accede con la credencial de tu laboratorio para gestionar incidentes, conocer la salud de los
                equipos del laboratorio y reportar fallas en segundos.
              </p>
            </div>

            <div className="mt-8 space-y-4 text-sm text-gray-600">
              <div className="flex items-start gap-3 rounded-2xl border border-gray-200 bg-white/80 px-4 py-3 shadow-sm">
                <div className="mt-1 h-2 w-2 rounded-full bg-[#2F5FB8]" />
                <div>
                  <p className="font-semibold text-gray-800">Sincronización en tiempo real</p>
                  <p className="text-gray-500">
                    Los cambios se reflejan al instante desde el servidor institucional.
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3 rounded-2xl border border-gray-200 bg-white/80 px-4 py-3 shadow-sm">
                <div className="mt-1 h-2 w-2 rounded-full bg-[#2F5FB8]" />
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
              <div className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#1D3A6B] to-[#2F5FB8] px-3 py-1 text-xs font-semibold uppercase tracking-wider text-white shadow-md">
                Acceso de laboratorio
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
                  placeholder="usuario_laboratorio"
                  required
                  disabled={isLoading}
                  className="w-full rounded-xl border border-gray-200 bg-gray-50 px-4 py-3 text-sm font-medium text-gray-900 placeholder:text-gray-400 shadow-sm transition focus:border-[#2F5FB8] focus:outline-none focus:ring-2 focus:ring-[#2F5FB8]/30 disabled:opacity-60"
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
                    className="w-full rounded-xl border border-gray-200 bg-gray-50 px-4 py-3 pr-12 text-sm font-medium text-gray-900 placeholder:text-gray-400 shadow-sm transition focus:border-[#2F5FB8] focus:outline-none focus:ring-2 focus:ring-[#2F5FB8]/30 disabled:opacity-60"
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

              {(error || notice) && (
                <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 shadow-sm">
                  {error || notice}
                  {notice && branding?.availability === 'SUSPENDED' && (
                    <div className="mt-2 flex items-center gap-2 text-xs text-red-600">
                      {branding.logoUrl && <img src={branding.logoUrl} alt={tenantName} className="h-6 w-6 object-contain" />}
                      <span>{tenantName}{branding.offline ? ' — sin conexión, mostrando marca guardada' : ''}</span>
                    </div>
                  )}
                </div>
              )}

              <button
                type="submit"
                disabled={isLoading}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#1D3A6B] to-[#2F5FB8] px-4 py-3 text-sm font-semibold text-white shadow-lg transition hover:from-[#2F5FB8] hover:to-[#1D3A6B] focus:outline-none focus:ring-2 focus:ring-[#2F5FB8]/40 focus:ring-offset-2 focus:ring-offset-white disabled:cursor-not-allowed disabled:opacity-60"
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
              Servidor actual: <span className="font-mono text-gray-700">{serverUrl || 'cargando...'}</span>
            </div>
          </div>
        </div>

        <p className="mt-12 text-xs text-gray-400">
          {`Copyright ${new Date().getFullYear()} ${brandName}. Todos los derechos reservados.`}
        </p>
      </div>

      {showServerConfig && (
        <ServerConfigModal
          onClose={() => setShowServerConfig(false)}
          onSaved={(snapshot) => setServerUrl(snapshot.url)}
        />
      )}
    </section>
  );
}

export default LoginScreen;
