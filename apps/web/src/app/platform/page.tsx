"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { listInstitutions, RestClientError } from "./_lib/api";
import {
  PRIMARY_ADMIN_STATE_LABELS,
  QUOTA_ALERT_LABELS,
  STATUS_LABELS,
  type InstitutionListItem,
  type PrimaryAdminState,
  type QuotaAlertLevel,
  type TenantStatus,
} from "./_lib/types";

const STATUS_OPTIONS: TenantStatus[] = ["PREPARATION", "ACTIVE", "SUSPENDED", "ARCHIVED"];
const QUOTA_OPTIONS: QuotaAlertLevel[] = ["NORMAL", "WARNING", "AT_LIMIT", "OVER_QUOTA"];
const ADMIN_STATE_OPTIONS: PrimaryAdminState[] = ["NONE", "INVITED", "ACTIVE", "DISABLED"];

function formatDate(value: string): string {
  return new Date(value).toLocaleString("es-CL", { dateStyle: "medium", timeStyle: "short" });
}

function StatusBadge({ status }: { status: TenantStatus }) {
  const styles: Record<TenantStatus, string> = {
    PREPARATION: "bg-amber-100 text-amber-800",
    ACTIVE: "bg-emerald-100 text-emerald-800",
    SUSPENDED: "bg-red-100 text-red-800",
    ARCHIVED: "bg-[var(--cf-fondo)] text-[var(--cf-tinta)]",
  };
  return (
    <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${styles[status]}`}>
      {STATUS_LABELS[status]}
    </span>
  );
}

function QuotaBadge({ alert }: { alert: QuotaAlertLevel | null }) {
  if (!alert || alert === "NORMAL") return null;
  const styles: Record<QuotaAlertLevel, string> = {
    NORMAL: "",
    WARNING: "bg-amber-100 text-amber-800",
    AT_LIMIT: "bg-orange-100 text-orange-800",
    OVER_QUOTA: "bg-red-100 text-red-800",
  };
  return (
    <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${styles[alert]}`}>
      {QUOTA_ALERT_LABELS[alert]}
    </span>
  );
}

export default function PlatformDashboardPage() {
  return (
    <Suspense fallback={<p className="text-sm text-[var(--cf-gris-texto)]">Cargando…</p>}>
      <PlatformDashboardContent />
    </Suspense>
  );
}

function PlatformDashboardContent() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const search = searchParams.get("search") ?? "";
  const status = (searchParams.get("status") as TenantStatus | null) ?? "";
  const quotaAlert = searchParams.get("quotaAlert") ?? "";
  const primaryAdminState = searchParams.get("primaryAdminState") ?? "";

  const [searchInput, setSearchInput] = useState(search);
  const [items, setItems] = useState<InstitutionListItem[] | null>(null);
  const [totalUnfiltered, setTotalUnfiltered] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const hasFilters = Boolean(search || status || quotaAlert || primaryAdminState);

  const updateParams = useCallback(
    (patch: Record<string, string>) => {
      const next = new URLSearchParams(searchParams.toString());
      Object.entries(patch).forEach(([key, value]) => {
        if (value) next.set(key, value);
        else next.delete(key);
      });
      router.replace(`/platform?${next.toString()}`);
    },
    [router, searchParams],
  );

  useEffect(() => {
    setSearchInput(search);
  }, [search]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    listInstitutions({
      search: search || undefined,
      status: status || undefined,
      quotaAlert: quotaAlert || undefined,
      primaryAdminState: primaryAdminState || undefined,
      cursor: undefined,
    })
      .then((res) => {
        if (cancelled) return;
        setItems(res.items);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(err instanceof RestClientError ? err.message : "No se pudo cargar la lista de instituciones");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [search, status, quotaAlert, primaryAdminState]);

  useEffect(() => {
    let cancelled = false;
    listInstitutions({}).then((res) => {
      if (!cancelled) setTotalUnfiltered(res.items.length);
    }).catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  const summary = useMemo(() => {
    if (!items) return null;
    const byStatus: Record<TenantStatus, number> = { PREPARATION: 0, ACTIVE: 0, SUSPENDED: 0, ARCHIVED: 0 };
    let overQuota = 0;
    let pendingPrimaryAdmin = 0;
    for (const item of items) {
      byStatus[item.status] += 1;
      if (item.quotaAlert === "OVER_QUOTA") overQuota += 1;
      if (item.primaryAdminState === "INVITED" || item.primaryAdminState === "NONE") pendingPrimaryAdmin += 1;
    }
    return { byStatus, overQuota, pendingPrimaryAdmin };
  }, [items]);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold">Instituciones</h1>
        <Link
          href="/platform/instituciones/nueva"
          className="rounded-md bg-[var(--cf-boton)] px-4 py-2 text-sm font-medium text-white hover:brightness-110"
        >
          Crear institución
        </Link>
      </div>

      {summary && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {STATUS_OPTIONS.filter((s) => s !== "ARCHIVED").map((s) => (
            <div key={s} className="rounded-lg border border-[var(--cf-borde)] bg-[var(--cf-superficie)] p-4">
              <p className="text-xs text-[var(--cf-gris-texto)]">{STATUS_LABELS[s]}</p>
              <p className="text-2xl font-semibold">{summary.byStatus[s]}</p>
            </div>
          ))}
          <div className="rounded-lg border border-[var(--cf-borde)] bg-[var(--cf-superficie)] p-4">
            <p className="text-xs text-[var(--cf-gris-texto)]">Sobrecuota</p>
            <p className="text-2xl font-semibold text-red-700 dark:text-red-400">{summary.overQuota}</p>
          </div>
          <div className="rounded-lg border border-[var(--cf-borde)] bg-[var(--cf-superficie)] p-4">
            <p className="text-xs text-[var(--cf-gris-texto)]">Admin. principal pendiente</p>
            <p className="text-2xl font-semibold text-amber-700 dark:text-amber-400">{summary.pendingPrimaryAdmin}</p>
          </div>
        </div>
      )}

      <form
        className="flex flex-wrap gap-3 rounded-lg border border-[var(--cf-borde)] bg-[var(--cf-superficie)] p-4"
        onSubmit={(e) => {
          e.preventDefault();
          updateParams({ search: searchInput });
        }}
      >
        <input
          type="text"
          value={searchInput}
          onChange={(e) => setSearchInput(e.target.value)}
          placeholder="Buscar por nombre o slug"
          className="min-w-[220px] flex-1 rounded-md border border-[var(--cf-borde)] px-3 py-2 text-sm"
        />
        <select
          value={status}
          onChange={(e) => updateParams({ status: e.target.value })}
          className="rounded-md border border-[var(--cf-borde)] px-3 py-2 text-sm"
        >
          <option value="">Todos los estados (sin archivadas)</option>
          {STATUS_OPTIONS.map((s) => (
            <option key={s} value={s}>{STATUS_LABELS[s]}</option>
          ))}
        </select>
        <select
          value={quotaAlert}
          onChange={(e) => updateParams({ quotaAlert: e.target.value })}
          className="rounded-md border border-[var(--cf-borde)] px-3 py-2 text-sm"
        >
          <option value="">Toda alerta de cuota</option>
          {QUOTA_OPTIONS.map((q) => (
            <option key={q} value={q}>{QUOTA_ALERT_LABELS[q]}</option>
          ))}
        </select>
        <select
          value={primaryAdminState}
          onChange={(e) => updateParams({ primaryAdminState: e.target.value })}
          className="rounded-md border border-[var(--cf-borde)] px-3 py-2 text-sm"
        >
          <option value="">Toda situación de admin. principal</option>
          {ADMIN_STATE_OPTIONS.map((a) => (
            <option key={a} value={a}>{PRIMARY_ADMIN_STATE_LABELS[a]}</option>
          ))}
        </select>
        <button type="submit" className="rounded-md border border-[var(--cf-borde)] px-4 py-2 text-sm hover:bg-[var(--cf-fondo)]">
          Buscar
        </button>
        {hasFilters && (
          <button
            type="button"
            onClick={() => {
              setSearchInput("");
              router.replace("/platform");
            }}
            className="rounded-md px-4 py-2 text-sm text-[var(--cf-gris-texto)] hover:underline"
          >
            Limpiar filtros
          </button>
        )}
      </form>

      {error && <p className="rounded-md bg-red-50 p-4 text-sm text-red-700">{error}</p>}

      {!error && loading && <p className="text-sm text-[var(--cf-gris-texto)]">Cargando…</p>}

      {!error && !loading && items && items.length === 0 && (
        <div className="rounded-lg border border-dashed border-[var(--cf-borde)] bg-[var(--cf-superficie)] p-8 text-center">
          {totalUnfiltered === 0 ? (
            <>
              <p className="text-lg font-medium">Todavía no hay instituciones</p>
              <p className="mt-1 text-sm text-[var(--cf-gris-texto)]">Crea la primera institución para comenzar a operar la plataforma.</p>
              <Link
                href="/platform/instituciones/nueva"
                className="mt-4 inline-block rounded-md bg-[var(--cf-boton)] px-4 py-2 text-sm font-medium text-white hover:brightness-110"
              >
                Crear institución
              </Link>
            </>
          ) : (
            <p className="text-sm text-[var(--cf-gris-texto)]">Ninguna institución coincide con los filtros aplicados.</p>
          )}
        </div>
      )}

      {!error && !loading && items && items.length > 0 && (
        <div className="overflow-hidden rounded-lg border border-[var(--cf-borde)] bg-[var(--cf-superficie)]">
          <table className="min-w-full divide-y divide-[var(--cf-borde)] text-sm">
            <thead className="bg-[var(--cf-fondo)] text-left text-xs uppercase text-[var(--cf-gris-texto)]">
              <tr>
                <th className="px-4 py-3">Institución</th>
                <th className="px-4 py-3">Estado</th>
                <th className="px-4 py-3">Admin. principal</th>
                <th className="px-4 py-3">Alertas</th>
                <th className="px-4 py-3">Última modificación</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--cf-borde)]">
              {items.map((item) => (
                <tr
                  key={item.id}
                  className="cursor-pointer hover:bg-[var(--cf-fondo)]"
                  onClick={() => router.push(`/platform/instituciones/${item.id}`)}
                >
                  <td className="px-4 py-3">
                    <p className="font-medium text-[var(--cf-tinta)]">{item.nombre}</p>
                    <p className="text-xs text-[var(--cf-gris-texto)]">/{item.slug}</p>
                  </td>
                  <td className="px-4 py-3"><StatusBadge status={item.status} /></td>
                  <td className="px-4 py-3">
                    <p>{item.primaryAdmin?.nombre ?? "—"}</p>
                    <p className="text-xs text-[var(--cf-gris-texto)]">{PRIMARY_ADMIN_STATE_LABELS[item.primaryAdminState]}</p>
                  </td>
                  <td className="px-4 py-3"><QuotaBadge alert={item.quotaAlert} /></td>
                  <td className="px-4 py-3 text-[var(--cf-gris-texto)]">{formatDate(item.updatedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
