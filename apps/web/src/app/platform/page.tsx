"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { listInstitutions, RestClientError } from "./_lib/api";
import {
  PRIMARY_ADMIN_STATE_LABELS,
  QUOTA_ALERT_LABELS,
  STATUS_LABELS,
  type InstitutionListItem,
  type InstitutionsResumen,
  type QuotaAlertLevel,
  type TenantStatus,
} from "./_lib/types";
import { resolveOutOfRangePage } from "./_lib/pagination";
import { formatearFechaHoraOGuion } from "@/lib/fechas";
import { SkeletonCard, SkeletonTable } from "@/components/ui/Skeleton";

const STATUS_OPTIONS: TenantStatus[] = ["PREPARATION", "ACTIVE", "SUSPENDED", "ARCHIVED"];
const PAGE_SIZE = 20;
const SEARCH_DEBOUNCE_MS = 300;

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
    <Suspense
      fallback={
        <div className="space-y-5" aria-busy="true" aria-label="Cargando instituciones">
          <div className="h-8 w-56 animate-pulse rounded bg-slate-200 motion-reduce:animate-none dark:bg-zinc-700" />
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {Array.from({ length: 4 }, (_, index) => (
              <SkeletonCard className="h-24" key={index} />
            ))}
          </div>
          <SkeletonCard className="h-20" />
          <SkeletonTable rows={7} columns={5} />
        </div>
      }
    >
      <PlatformDashboardContent />
    </Suspense>
  );
}

function PlatformDashboardContent() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const q = searchParams.get("q") ?? "";
  const status = (searchParams.get("status") as TenantStatus | null) ?? "";
  const page = Math.max(1, Number(searchParams.get("page")) || 1);

  const [searchInput, setSearchInput] = useState(q);
  const [items, setItems] = useState<InstitutionListItem[] | null>(null);
  const [total, setTotal] = useState<number | null>(null);
  const [resumen, setResumen] = useState<InstitutionsResumen | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const hasFilters = Boolean(q || status);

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
    setSearchInput(q);
  }, [q]);

  useEffect(() => {
    const handle = setTimeout(() => {
      if (searchInput !== q) {
        updateParams({ q: searchInput, page: "" });
      }
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(handle);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchInput]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    listInstitutions({
      q: q || undefined,
      status: status || undefined,
      page,
      pageSize: PAGE_SIZE,
    })
      .then((res) => {
        if (cancelled) return;
        const redirectTo = resolveOutOfRangePage(res.total, PAGE_SIZE, page);
        if (redirectTo !== null) {
          updateParams({ page: redirectTo > 1 ? String(redirectTo) : "" });
          return;
        }
        setItems(res.items);
        setTotal(res.total);
        setResumen(res.resumen);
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
  }, [q, status, page, updateParams]);

  const totalPages = total !== null ? Math.max(1, Math.ceil(total / PAGE_SIZE)) : null;
  const rangeStart = total && total > 0 ? (page - 1) * PAGE_SIZE + 1 : 0;
  const rangeEnd = total && total > 0 ? Math.min(total, page * PAGE_SIZE) : 0;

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

      {resumen && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {STATUS_OPTIONS.filter((s) => s !== "ARCHIVED").map((s) => (
            <div key={s} className="rounded-lg border border-[var(--cf-borde)] bg-[var(--cf-superficie)] p-4">
              <p className="text-xs text-[var(--cf-gris-texto)]">{STATUS_LABELS[s]}</p>
              <p className="text-2xl font-semibold">{resumen.byStatus[s]}</p>
            </div>
          ))}
          <div className="rounded-lg border border-[var(--cf-borde)] bg-[var(--cf-superficie)] p-4">
            <p className="text-xs text-[var(--cf-gris-texto)]">Admin. principal pendiente</p>
            <p className="text-2xl font-semibold text-amber-700 dark:text-amber-400">{resumen.pendingPrimaryAdmin}</p>
          </div>
        </div>
      )}

      <form
        className="flex flex-wrap gap-3 rounded-lg border border-[var(--cf-borde)] bg-[var(--cf-superficie)] p-4"
        onSubmit={(e) => {
          e.preventDefault();
          updateParams({ q: searchInput, page: "" });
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
          onChange={(e) => updateParams({ status: e.target.value, page: "" })}
          className="rounded-md border border-[var(--cf-borde)] px-3 py-2 text-sm"
        >
          <option value="">Todos los estados (sin archivadas)</option>
          {STATUS_OPTIONS.map((s) => (
            <option key={s} value={s}>{STATUS_LABELS[s]}</option>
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

      {!error && loading && <SkeletonTable rows={7} columns={5} />}

      {!error && !loading && items && items.length === 0 && (
        <div className="rounded-lg border border-dashed border-[var(--cf-borde)] bg-[var(--cf-superficie)] p-8 text-center">
          {!hasFilters ? (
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
                  className="relative hover:bg-[var(--cf-fondo)]"
                >
                  <td className="px-4 py-3">
                    <Link href={`/platform/instituciones/${item.id}`} aria-label={`Ver institución ${item.nombre}`} className="font-medium text-[var(--cf-tinta)] before:absolute before:inset-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--brand-primary)]">{item.nombre}</Link>
                    <p className="relative pointer-events-none text-xs text-[var(--cf-gris-texto)]">/{item.slug}</p>
                  </td>
                  <td className="px-4 py-3"><StatusBadge status={item.status} /></td>
                  <td className="px-4 py-3">
                    <p>{item.primaryAdmin?.nombre ?? "—"}</p>
                    <p className="text-xs text-[var(--cf-gris-texto)]">{PRIMARY_ADMIN_STATE_LABELS[item.primaryAdminState]}</p>
                  </td>
                  <td className="px-4 py-3"><QuotaBadge alert={item.quotaAlert} /></td>
                  <td className="px-4 py-3 text-[var(--cf-gris-texto)]">{formatearFechaHoraOGuion(item.updatedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--cf-borde)] px-4 py-3 text-sm text-[var(--cf-gris-texto)]">
            <p>
              {total !== null && total > 0
                ? `Mostrando ${rangeStart}–${rangeEnd} de ${total}`
                : null}
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => updateParams({ page: page - 1 > 1 ? String(page - 1) : "" })}
                className="rounded-md border border-[var(--cf-borde)] px-3 py-1.5 text-sm disabled:cursor-not-allowed disabled:opacity-50"
              >
                Anterior
              </button>
              <span>
                Página {page}{totalPages !== null ? ` de ${totalPages}` : ""}
              </span>
              <button
                type="button"
                disabled={totalPages !== null && page >= totalPages}
                onClick={() => updateParams({ page: String(page + 1) })}
                className="rounded-md border border-[var(--cf-borde)] px-3 py-1.5 text-sm disabled:cursor-not-allowed disabled:opacity-50"
              >
                Siguiente
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
