import React, { useState } from 'react';
import { Settings } from 'lucide-react';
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
      // Llamar al endpoint de login para Desktop (credenciales docente)
      const response = await fetch(`${apiUrl}/api/auth/login-desktop`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          username: formData.username,
          password: formData.password,
        }),
      });

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.error || 'Error al iniciar sesión');
      }

      const data = await response.json();

      // Extraer información de la credencial
      const userData = {
        id: data.credencial.id,
        username: data.credencial.username,
        descripcion: data.credencial.descripcion,
        equiposAsignados: data.credencial.equiposAsignados,
        token: data.token,
        type: 'DESKTOP_CREDENTIAL',
      };

      console.log('✅ Login exitoso:', userData.username);
      onLogin(userData);
    } catch (error: any) {
      console.error('❌ Error en login:', error);
      setError(error.message || 'Error al iniciar sesión. Verifica tu conexión.');
      setIsLoading(false);
    }
  };

  function handleServerConfigSave() {
    // Actualizar la URL cuando se guarde la configuración
    setApiUrlState(getApiUrl());
    setShowServerConfig(false);
  }

  return (
    <section className="flex items-center justify-center min-h-screen bg-gray-50">
      <div className="flex flex-col items-center w-full px-6 py-8" style={{ maxWidth: '28rem' }}>
        {/* Botón de configuración de servidor */}
        <button
          onClick={() => setShowServerConfig(true)}
          className="absolute top-4 right-4 p-2 text-gray-600 hover:text-gray-900 hover:bg-gray-100 rounded-lg transition-colors"
          title="Configurar servidor"
        >
          <Settings className="w-6 h-6" />
        </button>

        {/* Logo y título */}
        <div className="flex items-center mb-6">
          <div
            className="mr-3 flex items-center justify-center"
            style={{
              width: '40px',
              height: '40px',
              backgroundColor: '#dc2626',
              borderRadius: '8px',
            }}
          >
            <span className="text-white font-bold text-xl">I</span>
          </div>
          <h1 className="text-2xl font-semibold text-gray-900">
            Sistema de Control de Fallas
          </h1>
        </div>

        {/* Card del formulario */}
        <div className="w-full bg-white rounded-lg shadow p-6">
          <h2 className="text-xl font-bold text-gray-900 mb-6">
            Inicia sesión - Profesores
          </h2>

          <form onSubmit={handleSubmit} className="flex flex-col gap-4">
            {/* Username */}
            <div>
              <label htmlFor="username" className="block mb-2 text-sm font-medium text-gray-900">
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
              />
            </div>

            {/* Password */}
            <div>
              <label htmlFor="password" className="block mb-2 text-sm font-medium text-gray-900">
                Contraseña
              </label>
              <div style={{ position: 'relative' }}>
                <input
                  type={showPassword ? 'text' : 'password'}
                  id="password"
                  value={formData.password}
                  onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                  required
                  disabled={isLoading}
                  style={{ paddingRight: '2.5rem' }}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  disabled={isLoading}
                  style={{
                    position: 'absolute',
                    right: '0.75rem',
                    top: '50%',
                    transform: 'translateY(-50%)',
                    background: 'none',
                    border: 'none',
                    cursor: 'pointer',
                    color: '#6b7280',
                  }}
                >
                  {showPassword ? '👁️' : '👁️‍🗨️'}
                </button>
              </div>
            </div>

            {/* Error message */}
            {error && (
              <div
                style={{
                  padding: '0.75rem',
                  backgroundColor: '#fee2e2',
                  borderRadius: '0.5rem',
                  color: '#991b1b',
                  fontSize: '0.875rem',
                }}
              >
                {error}
              </div>
            )}

            {/* Submit button */}
            <button
              type="submit"
              disabled={isLoading}
              className="btn btn-primary w-full"
              style={{ marginTop: '0.5rem' }}
            >
              {isLoading ? (
                <span className="flex items-center gap-2">
                  <span className="animate-spin">⏳</span>
                  Iniciando sesión...
                </span>
              ) : (
                'Iniciar Sesión'
              )}
            </button>
          </form>
        </div>

        {/* Footer */}
        <p className="mt-6 text-sm text-gray-600">
          © {new Date().getFullYear()} Inacap. Todos los derechos reservados
        </p>

        {/* Indicador del servidor actual */}
        <div className="mt-3 text-xs text-gray-500 font-mono">
          Servidor: {apiUrl}
        </div>
      </div>

      {/* Modal de configuración de servidor */}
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
