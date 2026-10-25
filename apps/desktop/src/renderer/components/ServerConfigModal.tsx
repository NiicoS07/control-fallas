import React, { useEffect, useState } from 'react';
import { Server, X, Check, AlertCircle, RotateCcw, Save, Loader2 } from 'lucide-react';
import { invoke } from '../lib/ipc';

export interface ServerPreset {
  id: string;
  name: string;
  url: string;
}

export type ServerUrlSource = 'saved' | 'env' | 'default';

export interface ServerConfigSnapshot {
  url: string;
  source: ServerUrlSource;
  presets: ServerPreset[];
}

const SOURCE_LABELS: Record<ServerUrlSource, string> = {
  saved: 'Guardado en la app',
  env: 'Definido en .env',
  default: 'Por defecto',
};

type CheckStatus =
  | { state: 'checking' }
  | { state: 'ok'; latencyMs: number }
  | { state: 'error'; error?: string };

interface ServerConfigModalProps {
  onClose: () => void;
  onSaved: (snapshot: ServerConfigSnapshot) => void;
}

const ERROR_LABELS: Record<string, string> = {
  INVALID_URL: 'URL inválida.',
  PROTOCOL_NOT_ALLOWED: 'Solo se admite http:// o https://.',
  CREDENTIALS_NOT_ALLOWED: 'La URL no puede incluir usuario ni contraseña.',
  FRAGMENT_NOT_ALLOWED: 'La URL no puede incluir un fragmento (#).',
  PATH_NOT_ALLOWED: 'La URL no puede incluir una ruta, solo protocolo y dominio.',
  HOST_NOT_ALLOWED: 'Ese host no es un destino válido.',
  HTTPS_REQUIRED: 'Fuera de la red local se exige https://.',
  UNHEALTHY: 'El servidor respondió, pero no está saludable.',
  REDIRECTED: 'El servidor redirige a otra URL; no se sigue por seguridad.',
  TIMEOUT: 'El servidor no respondió a tiempo.',
  UNREACHABLE: 'No se pudo contactar al servidor.',
};

function describeError(code?: string): string {
  if (!code) return 'No fue posible contactar al servidor.';
  return ERROR_LABELS[code] || code;
}

function ServerConfigModal({ onClose, onSaved }: ServerConfigModalProps) {
  const [presets, setPresets] = useState<ServerPreset[]>([]);
  const [selectedUrl, setSelectedUrl] = useState('');
  const [customUrl, setCustomUrl] = useState('');
  const [usingCustom, setUsingCustom] = useState(false);
  const [checks, setChecks] = useState<Record<string, CheckStatus>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [currentUrl, setCurrentUrl] = useState('');
  const [currentSource, setCurrentSource] = useState<ServerUrlSource>('default');

  async function checkUrl(url: string) {
    if (!url) return;
    setChecks(prev => ({ ...prev, [url]: { state: 'checking' } }));
    try {
      const result = await invoke<{ status: 'ok' | 'error'; latencyMs?: number; error?: string }>('config.server.check', { url });
      setChecks(prev => ({
        ...prev,
        [url]: result.status === 'ok' ? { state: 'ok', latencyMs: result.latencyMs ?? 0 } : { state: 'error', error: result.error },
      }));
    } catch (err: any) {
      setChecks(prev => ({ ...prev, [url]: { state: 'error', error: err?.message } }));
    }
  }

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const snapshot = await invoke<ServerConfigSnapshot>('config.server.get');
        if (!active) return;
        setPresets(snapshot.presets);
        setSelectedUrl(snapshot.url);
        setCurrentUrl(snapshot.url);
        setCurrentSource(snapshot.source);
        const isPreset = snapshot.presets.some(preset => preset.url === snapshot.url);
        setUsingCustom(!isPreset);
        if (!isPreset) setCustomUrl(snapshot.url);
        for (const preset of snapshot.presets) void checkUrl(preset.url);
        if (!isPreset) void checkUrl(snapshot.url);
      } catch (err: any) {
        if (active) setError(err?.message || 'No fue posible cargar la configuración del servidor');
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function selectPreset(url: string) {
    setUsingCustom(false);
    setSelectedUrl(url);
    setError(null);
  }

  function selectCustom(value: string) {
    setUsingCustom(true);
    setCustomUrl(value);
    setSelectedUrl(value.trim());
    setError(null);
  }

  async function persist(url: string | null) {
    setSaving(true);
    setError(null);
    try {
      const snapshot = await invoke<ServerConfigSnapshot>('config.server.set', { url });
      onSaved(snapshot);
      onClose();
    } catch (err: any) {
      setError(describeError(err?.message));
    } finally {
      setSaving(false);
    }
  }

  function renderStatus(url: string) {
    const check = checks[url];
    if (!check) return null;
    if (check.state === 'checking') return <Loader2 className="h-4 w-4 animate-spin text-gray-400" />;
    if (check.state === 'ok') {
      return (
        <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-600">
          <Check className="h-4 w-4" /> {check.latencyMs} ms
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 text-xs font-medium text-rose-600">
        <AlertCircle className="h-4 w-4" /> {describeError(check.error)}
      </span>
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4 backdrop-blur-sm">
      <div className="w-full max-w-lg rounded-3xl border border-gray-200 bg-white p-6 shadow-xl">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[#2F5FB8]/10">
              <Server className="h-5 w-5 text-[#2F5FB8]" />
            </div>
            <div>
              <h2 className="text-lg font-semibold text-gray-900">Servidor</h2>
              <p className="text-sm text-gray-500">Elige a qué servidor se conecta la app</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            aria-label="Cerrar"
            className="flex h-8 w-8 items-center justify-center rounded-xl text-gray-400 transition hover:bg-gray-100 hover:text-gray-600 disabled:opacity-60"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {loading ? (
          <div className="mt-6 flex items-center justify-center py-8 text-sm text-gray-500">Cargando configuración...</div>
        ) : (
          <div className="mt-6 space-y-4">
            <div className="rounded-2xl border border-gray-200 bg-gray-50 px-4 py-3">
              <p className="text-xs font-medium text-gray-500">Servidor actual</p>
              <p className="font-mono text-sm text-gray-800">{currentUrl}</p>
              <p className="mt-1 text-xs text-gray-500">{SOURCE_LABELS[currentSource]}</p>
            </div>

            <div className="space-y-2">
              {presets.map(preset => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => selectPreset(preset.url)}
                  disabled={saving}
                  className={`flex w-full items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-left transition disabled:opacity-60 ${
                    !usingCustom && selectedUrl === preset.url
                      ? 'border-[#2F5FB8] bg-[#2F5FB8]/5'
                      : 'border-gray-200 hover:border-gray-300'
                  }`}
                >
                  <div>
                    <p className="text-sm font-semibold text-gray-800">{preset.name}</p>
                    <p className="font-mono text-xs text-gray-500">{preset.url}</p>
                  </div>
                  {renderStatus(preset.url)}
                </button>
              ))}
            </div>

            <div className="space-y-2">
              <label htmlFor="custom-server-url" className="text-sm font-medium text-gray-700">
                URL personalizada
              </label>
              <div className="flex gap-2">
                <input
                  id="custom-server-url"
                  type="text"
                  value={customUrl}
                  onChange={(e) => selectCustom(e.target.value)}
                  placeholder="https://192.168.1.20:3000"
                  disabled={saving}
                  className="flex-1 rounded-xl border border-gray-200 bg-gray-50 px-4 py-2.5 text-sm text-gray-900 placeholder:text-gray-400 shadow-sm transition focus:border-[#2F5FB8] focus:outline-none focus:ring-2 focus:ring-[#2F5FB8]/30 disabled:opacity-60"
                />
                <button
                  type="button"
                  onClick={() => customUrl.trim() && checkUrl(customUrl.trim())}
                  disabled={saving || !customUrl.trim()}
                  className="rounded-xl border border-gray-200 px-4 py-2.5 text-sm font-semibold text-gray-700 transition hover:bg-gray-50 disabled:opacity-60"
                >
                  Probar
                </button>
              </div>
              {usingCustom && renderStatus(customUrl.trim())}
            </div>

            {error && <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</div>}
          </div>
        )}

        <div className="mt-6 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => persist(null)}
            disabled={saving || loading}
            className="inline-flex items-center gap-2 rounded-xl border border-gray-200 px-4 py-2.5 text-sm font-semibold text-gray-700 transition hover:bg-gray-50 disabled:opacity-60"
          >
            <RotateCcw className="h-4 w-4" />
            Restablecer
          </button>
          <button
            type="button"
            onClick={() => persist(selectedUrl.trim())}
            disabled={saving || loading || !selectedUrl.trim()}
            className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#1D3A6B] to-[#2F5FB8] px-4 py-2.5 text-sm font-semibold text-white shadow-md transition hover:from-[#2F5FB8] hover:to-[#1D3A6B] disabled:cursor-not-allowed disabled:opacity-60"
          >
            <Save className="h-4 w-4" />
            Guardar
          </button>
        </div>
      </div>
    </div>
  );
}

export default ServerConfigModal;
