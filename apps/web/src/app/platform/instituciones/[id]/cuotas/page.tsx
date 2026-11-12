'use client';

import { useEffect, useState, useCallback } from 'react';
import { useParams } from 'next/navigation';
import { getQuotas, saveQuotas, RestClientError } from '../../../_lib/api';
import type { QuotaLimits, QuotasResponse } from '../../../_lib/types';
import { SkeletonCard, SkeletonForm } from '@/components/ui/Skeleton';

const DIMENSIONS: { key: keyof QuotaLimits; usageKey: keyof QuotasResponse['usage']; label: string }[] = [
  { key: 'maxAdmins', usageKey: 'admins', label: 'Administradores' },
  { key: 'maxSupportUsers', usageKey: 'supportUsers', label: 'Soportes' },
  { key: 'maxEquipment', usageKey: 'equipment', label: 'Equipos' },
  { key: 'maxSpaces', usageKey: 'spaces', label: 'Espacios' },
];

function alertLevel(usage: number, limit: number): 'NORMAL' | 'WARNING' | 'AT_LIMIT' | 'OVER_QUOTA' {
  if (usage > limit) return 'OVER_QUOTA';
  if (usage === limit) return 'AT_LIMIT';
  if (limit > 0 && usage >= limit * 0.8) return 'WARNING';
  return 'NORMAL';
}

const ALERT_STYLES: Record<string, string> = {
  NORMAL: 'text-green-700',
  WARNING: 'text-amber-700',
  AT_LIMIT: 'text-orange-700',
  OVER_QUOTA: 'text-red-700',
};

export default function CuotasPage() {
  const params = useParams<{ id: string }>();
  const tenantId = params.id;

  const [data, setData] = useState<QuotasResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState<QuotaLimits>({ maxAdmins: 1, maxSupportUsers: 1, maxEquipment: 1, maxSpaces: 1 });
  const [reason, setReason] = useState('');
  const [banner, setBanner] = useState<{ tone: 'error' | 'success'; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmDowngrade, setConfirmDowngrade] = useState(false);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const res = await getQuotas(tenantId);
      setData(res);
      if (res.limits) setForm(res.limits);
    } catch (error) {
      setBanner({ tone: 'error', text: error instanceof RestClientError ? error.message : 'No se pudieron cargar las cuotas' });
    } finally {
      setLoading(false);
    }
  }, [tenantId]);

  useEffect(() => { reload(); }, [reload]);

  if (loading && !data) return <div className="grid gap-4 lg:grid-cols-[1.2fr_0.8fr]" aria-busy="true"><SkeletonCard className="h-72" /><SkeletonForm fields={3} /></div>;
  if (!data) return null;

  const reducesBelowUsage = DIMENSIONS.some((d) => form[d.key] < data.usage[d.usageKey]);

  async function doSave() {
    setSaving(true);
    setBanner(null);
    try {
      await saveQuotas(tenantId, { expectedQuotaVersion: data!.version, limits: form, reason: reason.trim() });
      setBanner({ tone: 'success', text: 'Cuotas actualizadas' });
      setConfirmDowngrade(false);
      setReason('');
      await reload();
    } catch (error) {
      setBanner({ tone: 'error', text: error instanceof RestClientError ? error.message : 'No se pudieron guardar las cuotas' });
    } finally {
      setSaving(false);
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!reason.trim()) return;
    if (reducesBelowUsage && !confirmDowngrade) {
      setConfirmDowngrade(true);
      return;
    }
    doSave();
  }

  return (
    <div className="space-y-4">
      {banner && (
        <div className={`rounded-md px-4 py-2 text-sm ${banner.tone === 'error' ? 'bg-red-50 text-red-700' : 'bg-green-50 text-green-700'}`}>
          {banner.text}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4 rounded-lg border border-[var(--cf-borde)] bg-[var(--cf-superficie)] p-4">
        <table className="w-full text-sm">
          <thead className="text-left text-[var(--cf-gris-texto)]">
            <tr>
              <th className="py-1">Dimensión</th>
              <th className="py-1">Uso actual</th>
              <th className="py-1">Límite actual</th>
              <th className="py-1">Nuevo límite</th>
              <th className="py-1">Efecto estimado</th>
            </tr>
          </thead>
          <tbody>
            {DIMENSIONS.map((d) => {
              const usage = data.usage[d.usageKey];
              const currentLimit = data.limits ? data.limits[d.key] : null;
              const projected = alertLevel(usage, form[d.key]);
              return (
                <tr key={d.key} className="border-t border-[var(--cf-borde)]">
                  <td className="py-2 font-medium">{d.label}</td>
                  <td className="py-2">{usage}</td>
                  <td className="py-2">{currentLimit ?? '—'}</td>
                  <td className="py-2">
                    <input
                      type="number"
                      min={1}
                      value={form[d.key]}
                      onChange={(e) => setForm({ ...form, [d.key]: Number(e.target.value) })}
                      className="w-24 rounded-md border border-[var(--cf-borde)] px-2 py-1"
                    />
                  </td>
                  <td className={`py-2 font-medium ${ALERT_STYLES[projected]}`}>
                    {projected === 'OVER_QUOTA' ? 'Sobrecuota' : projected === 'AT_LIMIT' ? 'En el límite' : projected === 'WARNING' ? 'Advertencia' : 'Normal'}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>

        <label className="block text-sm">
          <span className="mb-1 block text-[var(--cf-gris-texto)]">Motivo del cambio *</span>
          <textarea
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            rows={2}
            className="w-full rounded-md border border-[var(--cf-borde)] px-3 py-2"
            placeholder="Por qué se ajustan estos límites"
          />
        </label>

        {confirmDowngrade && (
          <div className="rounded-md bg-amber-50 p-3 text-sm text-amber-800">
            Estás reduciendo un límite por debajo del uso actual. No se eliminará ni desactivará nada, pero la
            institución quedará en sobrecuota para esa dimensión hasta que el uso baje o el límite vuelva a subir.
            <div className="mt-2 flex gap-2">
              <button type="button" onClick={() => setConfirmDowngrade(false)} className="rounded-md border border-[var(--cf-borde)] px-3 py-1 text-sm">Cancelar</button>
              <button type="button" onClick={doSave} disabled={saving} className="rounded-md bg-amber-700 px-3 py-1 text-sm text-white disabled:opacity-50">
                Confirmar de todas formas
              </button>
            </div>
          </div>
        )}

        {!confirmDowngrade && (
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving || !reason.trim()}
              className="rounded-md bg-[var(--cf-boton)] px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
            >
              {saving ? 'Guardando…' : 'Guardar cuotas'}
            </button>
          </div>
        )}
      </form>
    </div>
  );
}
