'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter, useSearchParams, usePathname } from 'next/navigation';
import { listActivity, activityExportUrl, RestClientError } from './api';
import type { ActivityRow } from './types';
import { formatearFechaHoraOGuion } from '@/lib/fechas';
import { Skeleton } from '@/components/ui/Skeleton';

/**
 * Shared browser for `GET /api/platform/activity`, used both by the
 * per-institution "Actividad" tab (fixedTenantId set) and the global
 * `/platform/activity` view. Filters live in the URL querystring — not just
 * local state — so opening a detail entry (also a query param) never loses
 * them, per Core Flows §8 ("puede abrir el detalle de una entrada sin
 * perder los filtros").
 */
export default function ActivityBrowser({ fixedTenantId }: { fixedTenantId?: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const [items, setItems] = useState<ActivityRow[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const tenantId = fixedTenantId ?? (searchParams.get('tenantId') || undefined);
  const actorUserId = searchParams.get('actorUserId') || undefined;
  const action = searchParams.get('action') || undefined;
  const dateFrom = searchParams.get('dateFrom') || undefined;
  const dateTo = searchParams.get('dateTo') || undefined;
  const cursor = searchParams.get('cursor') || undefined;
  const entryId = searchParams.get('entry') || undefined;

  const filters = { tenantId, actorUserId, action, dateFrom, dateTo, cursor };

  function setParam(key: string, value: string | null) {
    const params = new URLSearchParams(searchParams.toString());
    if (value) params.set(key, value); else params.delete(key);
    if (key !== 'cursor') params.delete('cursor');
    router.push(`${pathname}?${params.toString()}`);
  }

  const reload = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await listActivity(filters);
      setItems(res.items);
      setNextCursor(res.nextCursor);
    } catch (err) {
      setError(err instanceof RestClientError ? err.message : 'No se pudo cargar la actividad');
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tenantId, actorUserId, action, dateFrom, dateTo, cursor]);

  useEffect(() => { reload(); }, [reload]);

  const selected = entryId ? items.find((i) => i.id === entryId) ?? null : null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3 rounded-lg border border-[var(--cf-borde)] bg-[var(--cf-superficie)] p-4">
        {!fixedTenantId && (
          <label className="text-sm">
            <span className="mb-1 block text-[var(--cf-gris-texto)]">Institución (ID)</span>
            <input
              defaultValue={tenantId ?? ''}
              onBlur={(e) => setParam('tenantId', e.target.value.trim() || null)}
              className="rounded-md border border-[var(--cf-borde)] px-2 py-1"
              placeholder="tenantId"
            />
          </label>
        )}
        <label className="text-sm">
          <span className="mb-1 block text-[var(--cf-gris-texto)]">Actor (userId)</span>
          <input
            defaultValue={actorUserId ?? ''}
            onBlur={(e) => setParam('actorUserId', e.target.value.trim() || null)}
            className="rounded-md border border-[var(--cf-borde)] px-2 py-1"
          />
        </label>
        <label className="text-sm">
          <span className="mb-1 block text-[var(--cf-gris-texto)]">Acción</span>
          <input
            defaultValue={action ?? ''}
            onBlur={(e) => setParam('action', e.target.value.trim() || null)}
            className="rounded-md border border-[var(--cf-borde)] px-2 py-1"
            placeholder="platform.tenant.suspend"
          />
        </label>
        <label className="text-sm">
          <span className="mb-1 block text-[var(--cf-gris-texto)]">Desde</span>
          <input
            type="date"
            defaultValue={dateFrom ?? ''}
            onChange={(e) => setParam('dateFrom', e.target.value || null)}
            className="rounded-md border border-[var(--cf-borde)] px-2 py-1"
          />
        </label>
        <label className="text-sm">
          <span className="mb-1 block text-[var(--cf-gris-texto)]">Hasta</span>
          <input
            type="date"
            defaultValue={dateTo ?? ''}
            onChange={(e) => setParam('dateTo', e.target.value || null)}
            className="rounded-md border border-[var(--cf-borde)] px-2 py-1"
          />
        </label>
        <a
          href={activityExportUrl(filters)}
          className="ml-auto rounded-md bg-[var(--cf-boton)] px-3 py-1.5 text-sm font-medium text-white hover:brightness-110"
        >
          Exportar CSV
        </a>
      </div>

      {error && <div className="rounded-md bg-red-50 px-4 py-2 text-sm text-red-700">{error}</div>}

      <div className="overflow-x-auto rounded-lg border border-[var(--cf-borde)] bg-[var(--cf-superficie)]" aria-busy={loading}>
        <table className="w-full text-sm">
          <thead className="bg-[var(--cf-fondo)] text-left text-[var(--cf-gris-texto)]">
            <tr>
              <th className="px-4 py-2">Fecha</th>
              {!fixedTenantId && <th className="px-4 py-2">Institución</th>}
              <th className="px-4 py-2">Actor</th>
              <th className="px-4 py-2">Acción</th>
              <th className="px-4 py-2">Motivo</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--cf-borde)]">
            {loading && Array.from({ length: 7 }, (_, row) => (
              <tr key={`skeleton-${row}`} aria-hidden="true">
                {Array.from({ length: fixedTenantId ? 4 : 5 }, (_, column) => (
                  <td className="px-4 py-3" key={column}><Skeleton className="h-4 w-full" /></td>
                ))}
              </tr>
            ))}
            {!loading && items.map((row) => (
              <tr
                key={row.id}
                className="cursor-pointer hover:bg-[var(--cf-fondo)]"
                onClick={() => setParam('entry', row.id)}
              >
                <td className="px-4 py-2 whitespace-nowrap">{formatearFechaHoraOGuion(row.createdAt)}</td>
                {!fixedTenantId && <td className="px-4 py-2">{row.tenantNombre ?? row.tenantId}</td>}
                <td className="px-4 py-2">{row.actorName} <span className="text-[var(--cf-gris-texto)]">({row.actorEmail})</span></td>
                <td className="px-4 py-2 font-mono text-xs">{row.action}</td>
                <td className="px-4 py-2 text-[var(--cf-gris-texto)]">{row.reason ?? '—'}</td>
              </tr>
            ))}
            {!loading && items.length === 0 && (
              <tr><td colSpan={5} className="px-4 py-6 text-center text-[var(--cf-gris-texto)]">Sin actividad para estos filtros</td></tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="flex justify-end">
        {nextCursor && (
          <button
            type="button"
            onClick={() => setParam('cursor', nextCursor)}
            className="rounded-md border border-[var(--cf-borde)] px-3 py-1.5 text-sm"
          >
            Ver más
          </button>
        )}
      </div>

      {selected && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => setParam('entry', null)}>
          <div className="w-full max-w-lg rounded-lg bg-[var(--cf-superficie)] p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <h3 className="mb-3 text-lg font-semibold text-[var(--cf-tinta)]">{selected.action}</h3>
            <dl className="space-y-2 text-sm">
              <Row label="Institución" value={selected.tenantNombre ?? selected.tenantId} />
              <Row label="Actor" value={`${selected.actorName} (${selected.actorEmail})`} />
              <Row label="Fecha" value={formatearFechaHoraOGuion(selected.createdAt)} />
              <Row label="Entidad" value={`${selected.entityType} · ${selected.entityId}`} />
              <Row label="Motivo" value={selected.reason ?? '—'} />
              <div>
                <dt className="text-[var(--cf-gris-texto)]">Antes</dt>
                <dd><pre className="mt-1 max-h-40 overflow-auto rounded bg-[var(--cf-fondo)] p-2 text-xs">{JSON.stringify(selected.beforeSnapshot, null, 2)}</pre></dd>
              </div>
              <div>
                <dt className="text-[var(--cf-gris-texto)]">Después</dt>
                <dd><pre className="mt-1 max-h-40 overflow-auto rounded bg-[var(--cf-fondo)] p-2 text-xs">{JSON.stringify(selected.afterSnapshot, null, 2)}</pre></dd>
              </div>
            </dl>
            <div className="mt-4 flex justify-end">
              <button type="button" onClick={() => setParam('entry', null)} className="rounded-md border border-[var(--cf-borde)] px-3 py-1.5 text-sm">Cerrar</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-4">
      <dt className="text-[var(--cf-gris-texto)]">{label}</dt>
      <dd className="text-right font-medium text-[var(--cf-tinta)]">{value}</dd>
    </div>
  );
}
