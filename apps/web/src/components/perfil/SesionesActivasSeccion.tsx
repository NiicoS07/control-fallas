'use client';

import { useCallback, useEffect, useState } from 'react';
import { formatearFechaHoraOGuion } from '@/lib/fechas';
import { SkeletonList } from '@/components/ui/Skeleton';

type SessionRow = {
  sessionId: string;
  etiquetaDispositivo: string;
  creadoEn: string;
  ultimaActividadEn: string;
  venceEn: string;
  actual: boolean;
};

async function responseError(response: Response): Promise<string> {
  try {
    const payload: unknown = await response.json();
    if (payload && typeof payload === 'object') {
      const record = payload as { message?: unknown; error?: unknown };
      if (typeof record.message === 'string') return record.message;
      if (typeof record.error === 'string') return record.error;
      if (record.error && typeof record.error === 'object') {
        const nestedMessage = (record.error as { message?: unknown }).message;
        if (typeof nestedMessage === 'string') return nestedMessage;
      }
    }
    return 'No se pudo completar la operación.';
  } catch {
    return 'No se pudo completar la operación.';
  }
}

export function SesionesActivasSeccion() {
  const [sessions, setSessions] = useState<SessionRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await fetch('/api/perfil/sesiones', { cache: 'no-store' });
      if (!response.ok) throw new Error(await responseError(response));
      const payload: unknown = await response.json();
      if (!payload || typeof payload !== 'object') {
        throw new Error('Respuesta inválida al cargar sesiones.');
      }
      const data = (payload as { data?: unknown }).data;
      if (!Array.isArray(data)) {
        throw new Error('Respuesta inválida al cargar sesiones.');
      }
      setSessions(data as SessionRow[]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudieron cargar las sesiones.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const closeSession = async (path: string, successMessage: string) => {
    setBusy(path);
    setError('');
    setNotice('');
    const closingOthers = path.endsWith('cerrar-otras');
    try {
      const response = await fetch(path, {
        method: closingOthers ? 'POST' : 'DELETE',
        headers: {
          'Idempotency-Key': crypto.randomUUID(),
          ...(closingOthers ? { 'Content-Type': 'application/json' } : {}),
        },
        ...(closingOthers ? { body: '{}' } : {}),
      });
      if (!response.ok) throw new Error(await responseError(response));
      setNotice(successMessage);
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo cerrar la sesión.');
    } finally {
      setBusy(null);
    }
  };

  const closeOthers = () => {
    if (window.confirm('¿Cerrar todas las demás sesiones de tu cuenta?')) {
      void closeSession('/api/perfil/sesiones/cerrar-otras', 'Las demás sesiones se cerraron.');
    }
  };

  return (
    <section aria-labelledby="sesiones-activas-heading" className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="sesiones-activas-heading" className="text-lg font-semibold text-slate-900">
            Sesiones activas
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Dispositivos donde tu cuenta mantiene una sesión iniciada.
          </p>
        </div>
        <button
          type="button"
          onClick={closeOthers}
          disabled={loading || busy !== null || sessions.filter((session) => !session.actual).length === 0}
          className={[
            'rounded-md border border-slate-300 px-3 py-2 text-sm font-medium',
            'text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed',
            'disabled:opacity-50',
          ].join(' ')}
        >
          {busy?.endsWith('cerrar-otras') ? 'Cerrando…' : 'Cerrar las otras'}
        </button>
      </div>

      {error && (
        <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-800">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
          {notice}
        </p>
      )}

      {loading ? (
        <SkeletonList rows={3} />
      ) : sessions.length === 0 ? (
        <p className="text-sm text-slate-600">No hay sesiones activas registradas.</p>
      ) : (
        <ul className="divide-y divide-slate-200 rounded-lg border border-slate-200">
          {sessions.map((session) => (
            <li key={session.sessionId} className="flex flex-wrap items-center justify-between gap-3 p-4">
              <div className="min-w-0">
                <p className="font-medium text-slate-900">
                  {session.etiquetaDispositivo}
                  {session.actual && (
                    <span className="ml-2 rounded-full bg-blue-50 px-2 py-0.5 text-xs font-medium text-blue-800">
                      Esta sesión
                    </span>
                  )}
                </p>
                <p className="mt-1 text-sm text-slate-600">
                  Iniciada: {formatearFechaHoraOGuion(session.creadoEn)}
                </p>
                {new Date(session.ultimaActividadEn).getTime() > new Date(session.creadoEn).getTime() && (
                  <p className="mt-1 text-sm text-slate-600">
                    Renovada: {formatearFechaHoraOGuion(session.ultimaActividadEn)}
                  </p>
                )}
              </div>
              {!session.actual && (
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() =>
                    void closeSession(
                      `/api/perfil/sesiones/${encodeURIComponent(session.sessionId)}`,
                      'La sesión se cerró.',
                    )
                  }
                  className="rounded-md px-3 py-2 text-sm font-medium text-red-700 hover:bg-red-50 disabled:opacity-50"
                >
                  {busy?.includes(session.sessionId) ? 'Cerrando…' : 'Cerrar'}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
