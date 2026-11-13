"use client";
import { etiquetaEstado } from "@/lib/estados/presentacion";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { apiJson } from "@/lib/api/client";
import { useTenantId } from "@/hooks/useRealtimeLabs";
import { getRealtimeClient, getRealtimeProviderName } from "@/lib/realtime";
import { queryKeys } from "@/lib/realtime/query-keys";
import {
  distribuirMantencionesProgramadas,
  ESTADO_FILTRO_PROGRAMADAS_DEFAULT,
} from "@/lib/mantenciones/programadas-lista";

type Fila = {
  id: number;
  titulo: string;
  estado: string;
  periodo: string;
  descripcion: string;
  laboratorio?: { id: number; nombre: string };
  asignaciones: { usuarioId: string; nombre: string }[];
  progreso: { total: number; listos: number; resueltos: number };
};
export default function MantencionesProgramadas() {
  const { data: session } = useSession();
  const esAdmin =
    (session?.user as { rol?: string } | undefined)?.rol === "ADMIN";
  const tenantId = useTenantId();
  const secuencia = useRef(0);
  const [filas, setFilas] = useState<Fila[]>([]);
  const [error, setError] = useState("");
  const [cargando, setCargando] = useState(true);
  const [periodo, setPeriodo] = useState("");
  const [laboratorio, setLaboratorio] = useState("");
  const [estado, setEstado] = useState(ESTADO_FILTRO_PROGRAMADAS_DEFAULT);
  const [soloMias, setSoloMias] = useState(false);
  const cargar = useCallback(async () => {
    const peticion = ++secuencia.current;
    try {
      const filas = await apiJson<Fila[]>("/api/mantenciones-programadas");
      if (peticion !== secuencia.current) return;
      setFilas(filas);
      setError("");
    } catch (e) {
      if (peticion !== secuencia.current) return;
      setError(e instanceof Error ? e.message : "No se pudo cargar");
    } finally {
      if (peticion === secuencia.current) setCargando(false);
    }
  }, []);
  useEffect(() => {
    void cargar();
  }, [cargar]);
  useEffect(() => {
    if (!tenantId) return;
    return getRealtimeClient().subscribe(
      getRealtimeProviderName() === "socket"
        ? queryKeys.ticketsList(tenantId)
        : "tickets-updated",
      () => void cargar(),
    );
  }, [tenantId, cargar]);
  const labs = [
    ...new Map(
      filas
        .filter((f) => f.laboratorio)
        .map((f) => [f.laboratorio!.id, f.laboratorio!]),
    ).values(),
  ];
  const filtradas = filas.filter(
    (f) =>
      (!periodo || f.periodo.toLowerCase().includes(periodo.toLowerCase())) &&
      (!laboratorio || String(f.laboratorio?.id) === laboratorio) &&
      (!soloMias ||
        f.asignaciones.some(
          (a) =>
            a.usuarioId === (session?.user as { id?: string } | undefined)?.id,
        )),
  );
  const organizadas = distribuirMantencionesProgramadas(filtradas, estado);
  const renderTarjeta = (f: Fila) => (
    <Link
      href={`/mantenciones/programadas/${f.id}`}
      key={f.id}
      className="space-y-3 rounded-xl border border-gray-200 bg-white p-5 dark:border-zinc-700 dark:bg-zinc-800"
    >
      <div className="flex flex-wrap justify-between gap-2">
        <span className="text-sm text-gray-500">
          #{f.id} · {f.periodo}
        </span>
        <span className="rounded-full border px-2 py-0.5 text-xs">
          {etiquetaEstado(f.estado)}
        </span>
      </div>
      <h2 className="font-semibold">
        {f.laboratorio?.nombre ?? f.titulo}
      </h2>
      <p className="line-clamp-2 text-sm">{f.descripcion}</p>
      <progress
        className="h-2 w-full accent-[var(--brand-primary)]"
        value={f.progreso.resueltos}
        max={f.progreso.total || 1}
        aria-label="Equipos resueltos"
      />
      <p className="text-sm">
        {f.progreso.listos} listos · {f.progreso.resueltos}/
        {f.progreso.total} resueltos
      </p>
      <p className="text-sm text-gray-500">
        {f.asignaciones.length
          ? `La tomaron: ${f.asignaciones.map((a) => a.nombre).join(", ")}`
          : "Sin soportes asignados"}
      </p>
    </Link>
  );
  return (
    <main className="mx-auto max-w-6xl space-y-5 p-4">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">Mantenciones programadas</h1>
          <p className="text-sm text-gray-500">
            Planificación semestral y avance por equipo. Soporte la ejecuta
            desde la app móvil.
          </p>
        </div>
        {esAdmin && (
          <Link
            href="/mantenciones/programadas/nueva"
            className="rounded-xl bg-[var(--brand-primary)] px-4 py-2 text-white"
          >
            Nueva mantención programada
          </Link>
        )}
      </header>
      <div className="grid gap-3 rounded-xl border border-gray-200 bg-white p-4 dark:border-zinc-700 dark:bg-zinc-800 sm:grid-cols-4">
        <label className="text-sm">
          Período
          <input
            className="mt-1 w-full rounded-lg border bg-transparent p-2"
            value={periodo}
            onChange={(e) => setPeriodo(e.target.value)}
            placeholder="Ej. 2027-1"
          />
        </label>
        <label className="text-sm">
          Laboratorio
          <select
            className="mt-1 w-full rounded-lg border bg-transparent p-2"
            value={laboratorio}
            onChange={(e) => setLaboratorio(e.target.value)}
          >
            <option value="">Todos</option>
            {labs.map((l) => (
              <option key={l.id} value={l.id}>
                {l.nombre}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm">
          Estado
          <select
            className="mt-1 w-full rounded-lg border bg-transparent p-2"
            value={estado}
            onChange={(e) => setEstado(e.target.value)}
          >
            <option value="todos">Todos</option>
            <option value="abiertas">Abiertas</option>
            <option value="CERRADO">Cerradas</option>
            <option value="CANCELADO">Canceladas</option>
          </select>
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={soloMias}
            onChange={(e) => setSoloMias(e.target.checked)}
          />{" "}
          Solo las que tomé
        </label>
      </div>
      {error && (
        <p role="alert" className="text-red-600">
          {error}{" "}
          <button className="underline" onClick={() => void cargar()}>
            Reintentar
          </button>
        </p>
      )}
      {cargando ? (
        <div aria-busy="true" aria-label="Cargando…" className="grid gap-4 md:grid-cols-2">{[0,1,2,3].map((i) => <div key={i} className="min-w-0 space-y-4 overflow-hidden py-3"><div className="flex justify-between gap-4"><div className="min-w-0 flex-1 space-y-2"><div className="skeleton-shimmer h-5 w-2/3 rounded"/><div className="skeleton-shimmer h-4 w-1/2 rounded"/></div><div className="skeleton-shimmer h-6 w-20 rounded"/></div><div className="skeleton-shimmer h-2 w-full rounded-full"/><div className="flex justify-between"><div className="skeleton-shimmer h-4 w-1/3 rounded"/><div className="skeleton-shimmer h-4 w-1/4 rounded"/></div></div>)}</div>
      ) : !organizadas.visibles.length && !organizadas.cerradas.length ? (
        <p className="rounded-xl border p-6 text-gray-500">
          {estado === "abiertas"
            ? "No hay mantenciones abiertas."
            : "No hay mantenciones con estos filtros."}
        </p>
      ) : (
        <div className="space-y-5">
          {organizadas.visibles.length > 0 ? (
            <div className="grid gap-4 md:grid-cols-2">
              {organizadas.visibles.map(renderTarjeta)}
            </div>
          ) : organizadas.contraerCerradas ? (
            <p className="py-2 text-sm text-gray-500 dark:text-gray-400">
              No hay mantenciones abiertas.
            </p>
          ) : null}
          {organizadas.contraerCerradas && organizadas.cerradas.length > 0 && (
            <details className="border-t border-gray-200 pt-3 dark:border-zinc-700">
              <summary className="group flex w-fit cursor-pointer list-none items-center gap-2 text-sm font-medium text-gray-600 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--brand-primary)] dark:text-gray-300">
                <span aria-hidden="true" className="inline-block transition-transform group-open:rotate-90">›</span>
                Cerradas · {organizadas.cerradas.length}
              </summary>
              <div className="mt-3 grid gap-4 md:grid-cols-2">
                {organizadas.cerradas.map(renderTarjeta)}
              </div>
            </details>
          )}
        </div>
      )}
    </main>
  );
}
