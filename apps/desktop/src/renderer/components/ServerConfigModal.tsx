import React, { useState, useEffect } from 'react';
import { X, Server, Check, AlertCircle, RotateCcw } from 'lucide-react';
import { getApiUrl, setApiUrl, resetApiUrl, checkServerHealth } from '../config/api';

interface ServerConfigModalProps {
  onClose: () => void;
  onSave?: () => void;
}

const PRESET_SERVERS = [
  {
    name: 'Desarrollo Local',
    url: 'http://localhost:3000',
    description: 'Servidor en tu computadora',
  },
  {
    name: 'Producción (Vercel)',
    url: 'https://control-fallas.vercel.app',
    description: 'Servidor en la nube',
  },
];

function ServerConfigModal({ onClose, onSave }: ServerConfigModalProps) {
  const [customUrl, setCustomUrl] = useState('');
  const [currentUrl, setCurrentUrl] = useState(getApiUrl());
  const [checking, setChecking] = useState(false);
  const [healthStatus, setHealthStatus] = useState<{
    [key: string]: boolean | null;
  }>({});
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    // Verificar salud de servidores preconfigurados
    PRESET_SERVERS.forEach((server) => {
      checkHealth(server.url);
    });
  }, []);

  async function checkHealth(url: string) {
    setHealthStatus((prev) => ({ ...prev, [url]: null }));

    const isHealthy = await checkServerHealth(url);

    setHealthStatus((prev) => ({ ...prev, [url]: isHealthy }));
  }

  function handleSelectPreset(url: string) {
    setApiUrl(url);
    setCurrentUrl(url);
    setError(null);

    // Notificar al padre que se guardó
    if (onSave) {
      onSave();
    }
  }

  function handleSetCustomUrl() {
    if (!customUrl.trim()) {
      setError('Ingresa una URL válida');
      return;
    }

    try {
      const url = new URL(customUrl.trim());
      setApiUrl(url.origin);
      setCurrentUrl(url.origin);
      setCustomUrl('');
      setError(null);

      if (onSave) {
        onSave();
      }
    } catch (e) {
      setError('URL inválida. Debe incluir protocolo (http:// o https://)');
    }
  }

  function handleReset() {
    resetApiUrl();
    setCurrentUrl(getApiUrl());
    setCustomUrl('');
    setError(null);

    if (onSave) {
      onSave();
    }
  }

  function getStatusIcon(url: string) {
    const status = healthStatus[url];

    if (status === null) {
      return (
        <div className="w-4 h-4 border-2 border-gray-400 border-t-transparent rounded-full animate-spin" />
      );
    }

    if (status === true) {
      return <Check className="w-5 h-5 text-green-600" />;
    }

    return <AlertCircle className="w-5 h-5 text-red-600" />;
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      {/* Overlay */}
      <div
        className="absolute inset-0 bg-black/60"
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Modal */}
      <div className="relative z-10 bg-white rounded-xl shadow-2xl w-full max-w-lg mx-4">
        {/* Header */}
        <div className="flex items-center justify-between p-6 border-b border-gray-200">
          <div className="flex items-center gap-3">
            <div className="flex items-center justify-center w-10 h-10 bg-blue-100 rounded-lg">
              <Server className="w-6 h-6 text-blue-600" />
            </div>
            <div>
              <h2 className="text-xl font-bold text-gray-900">Configuración de Servidor</h2>
              <p className="text-sm text-gray-600">
                Cambia el servidor al que se conecta la app
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 hover:bg-gray-100 rounded-lg transition-colors"
            aria-label="Cerrar"
          >
            <X className="w-5 h-5 text-gray-500" />
          </button>
        </div>

        {/* Content */}
        <div className="p-6 space-y-4">
          {/* Servidor actual */}
          <div className="bg-blue-50 border border-blue-200 rounded-lg p-4">
            <p className="text-sm font-medium text-blue-800 mb-1">Servidor Actual</p>
            <p className="font-mono text-sm text-blue-900">{currentUrl}</p>
          </div>

          {/* Servidores preconfigurados */}
          <div>
            <h3 className="text-sm font-semibold text-gray-700 mb-3">
              Servidores Disponibles
            </h3>
            <div className="space-y-2">
              {PRESET_SERVERS.map((server) => (
                <button
                  key={server.url}
                  onClick={() => handleSelectPreset(server.url)}
                  className={`w-full flex items-center justify-between p-3 border rounded-lg transition-colors ${
                    currentUrl === server.url
                      ? 'border-blue-500 bg-blue-50'
                      : 'border-gray-300 hover:border-blue-400 hover:bg-blue-50'
                  }`}
                >
                  <div className="text-left flex-1">
                    <p className="font-semibold text-gray-900 text-sm">{server.name}</p>
                    <p className="text-xs text-gray-600">{server.description}</p>
                    <p className="font-mono text-xs text-gray-500 mt-1">{server.url}</p>
                  </div>
                  <div className="ml-3">{getStatusIcon(server.url)}</div>
                </button>
              ))}
            </div>
          </div>

          {/* URL personalizada */}
          <div>
            <h3 className="text-sm font-semibold text-gray-700 mb-2">
              Servidor Personalizado
            </h3>
            <div className="flex gap-2">
              <input
                type="text"
                value={customUrl}
                onChange={(e) => setCustomUrl(e.target.value)}
                placeholder="https://mi-servidor.com"
                className="flex-1 px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent text-sm"
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    handleSetCustomUrl();
                  }
                }}
              />
              <button
                onClick={handleSetCustomUrl}
                className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors text-sm font-medium"
              >
                Usar
              </button>
            </div>
            {error && (
              <div className="mt-2 flex items-start gap-2 text-sm text-red-600">
                <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
                <p>{error}</p>
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between p-6 border-t border-gray-200">
          <button
            onClick={handleReset}
            className="flex items-center gap-2 px-4 py-2 text-gray-700 hover:bg-gray-100 rounded-lg transition-colors text-sm font-medium"
          >
            <RotateCcw className="w-4 h-4" />
            Restablecer
          </button>
          <button
            onClick={onClose}
            className="px-4 py-2 bg-red-600 text-white rounded-lg hover:bg-red-700 transition-colors text-sm font-medium"
          >
            Cerrar
          </button>
        </div>
      </div>
    </div>
  );
}

export default ServerConfigModal;
