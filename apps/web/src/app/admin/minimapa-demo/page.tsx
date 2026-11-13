"use client";

import { useEffect, useMemo, useState } from "react";
import { useSession } from "next-auth/react";
import MiniPlano, { type MiniPlanoModo } from "@/components/laboratorios/MiniPlano";
import { etiquetaCortaEquipo, parsearLayoutMiniPlano } from "@/lib/miniplano";
import { hrefDetalleEquipo } from "@/lib/equipo-enlace";
import { apiFetch } from "@/lib/api/client";
import { SkeletonCard } from "@/components/ui/Skeleton";

type DemoEquipo = {
  id: number;
  codigoQR?: string | null;
  nombre?: string | null;
  tipo?: { nombre?: string | null } | null;
};

type Lab = {
  id: number;
  nombre: string;
  layoutJson?: unknown;
  equipos?: DemoEquipo[];
};

const MODOS: MiniPlanoModo[] = ["ver", "marcar", "uno", "varios"];

function equiposEnPlano(laboratorio?: Lab): number[] {
  if (!laboratorio) return [];
  return [...new Set(parsearLayoutMiniPlano(laboratorio.layoutJson)
    .flat()
    .flatMap((slot) => slot.equipoId ? [slot.equipoId] : []))];
}

export default function MiniPlanoDemoPage() {
  const { data: session, status } = useSession();
  const [laboratorios, setLaboratorios] = useState<Lab[]>([]);
  const [laboratorioId, setLaboratorioId] = useState<number>();
  const [modo, setModo] = useState<MiniPlanoModo>("ver");
  const [tamano, setTamano] = useState<"mini" | "medio" | "grande">("mini");
  const [seleccion, setSeleccion] = useState<number[]>([]);
  const [equipoMarcado, setEquipoMarcado] = useState<number>();
  const [affectedGroup, setAffectedGroup] = useState(0);
  const [markRevision, setMarkRevision] = useState(0);
  const [error, setError] = useState("");

  useEffect(() => {
    apiFetch("/api/laboratorios", { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error("No se pudieron cargar laboratorios");
        const data = await response.json();
        const items: Lab[] = Array.isArray(data) ? data : data.laboratorios ?? [];
        setLaboratorios(items);
        setLaboratorioId(items[0]?.id);
      })
      .catch((reason: Error) => setError(reason.message));
  }, []);

  useEffect(() => {
    if (!laboratorioId) return;
    apiFetch(`/api/laboratorios/${laboratorioId}`, { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) return;
        const item: Lab = await response.json();
        setLaboratorios((current) => current.map((lab) => lab.id === item.id ? item : lab));
      })
      .catch(() => {});
  }, [laboratorioId]);

  const laboratorio = laboratorios.find((lab) => lab.id === laboratorioId);
  const locatedIds = useMemo(() => equiposEnPlano(laboratorio), [laboratorio]);
  const equipos = useMemo(() => {
    const byId = new Map((laboratorio?.equipos ?? []).map((equipo) => [equipo.id, equipo]));
    for (const slot of parsearLayoutMiniPlano(laboratorio?.layoutJson).flat()) {
      if (slot.equipoId && slot.equipo && !byId.has(slot.equipoId)) byId.set(slot.equipoId, slot.equipo);
    }
    return byId;
  }, [laboratorio]);
  const affectedIds = locatedIds.length
    ? locatedIds.slice(affectedGroup % locatedIds.length, affectedGroup % locatedIds.length + 3)
    : [];
  const equipoMarcadoVisible = equipoMarcado && locatedIds.includes(equipoMarcado)
    ? equipoMarcado
    : locatedIds[0];
  const etiquetasSeleccionadas = seleccion.map((id) => {
    const equipo = equipos.get(id);
    return equipo?.codigoQR ?? equipo?.nombre ?? "Equipo sin código";
  });

  if (status === "loading") {
    return (
      <main
        className="mx-auto max-w-7xl space-y-5 p-4 sm:p-6"
        aria-busy="true"
        aria-label="Cargando demostración"
      >
        <div className="h-8 w-72 animate-pulse rounded bg-slate-200 motion-reduce:animate-none dark:bg-zinc-700" />
        <SkeletonCard className="h-[32rem]" />
      </main>
    );
  }
  if ((session?.user as { rol?: string } | undefined)?.rol !== "ADMIN") {
    return <main className="p-6">Acceso restringido a administradores.</main>;
  }

  return (
    <main className="mx-auto max-w-4xl space-y-5 p-4 sm:p-6">
      <header>
        <p className="text-sm font-medium text-sky-700 dark:text-sky-300">QA interno</p>
        <h1 className="text-2xl font-bold text-zinc-900 dark:text-white">Demostración de MiniPlano</h1>
        <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-300">
          Prueba los modos de lectura, marcado y selección antes de integrarlo en flujos.
        </p>
      </header>

      <div className="flex flex-wrap gap-3">
        <label className="text-sm">
          Laboratorio
          <select className="ml-2 rounded-lg border bg-white px-3 py-2 dark:border-zinc-700 dark:bg-zinc-900" value={laboratorioId ?? ""} onChange={(event) => {
            setLaboratorioId(Number(event.target.value));
            setSeleccion([]);
            setAffectedGroup(0);
          }}>
            {laboratorios.map((lab) => <option key={lab.id} value={lab.id}>{lab.nombre}</option>)}
          </select>
        </label>
        <label className="text-sm">
          Modo
          <select className="ml-2 rounded-lg border bg-white px-3 py-2 dark:border-zinc-700 dark:bg-zinc-900" value={modo} onChange={(event) => setModo(event.target.value as MiniPlanoModo)}>
            {MODOS.map((value) => <option key={value} value={value}>{value}</option>)}
          </select>
        </label>
        <label className="text-sm">
          Tamaño
          <select className="ml-2 rounded-lg border bg-white px-3 py-2 dark:border-zinc-700 dark:bg-zinc-900" value={tamano} onChange={(event) => setTamano(event.target.value as "mini" | "medio" | "grande")}>
            <option value="mini">Mini</option>
            <option value="medio">Medio</option>
            <option value="grande">Grande</option>
          </select>
        </label>
        {modo === "ver" && locatedIds.length > 0 && (
          <button type="button" className="rounded-lg border px-3 py-2 text-sm dark:border-zinc-700" onClick={() => setAffectedGroup((current) => current + 3)}>
            Cambiar equipos afectados
          </button>
        )}
        {modo === "marcar" && locatedIds.length > 0 && (
          <>
            <label className="text-sm">
              Equipo a marcar
              <select className="ml-2 rounded-lg border bg-white px-3 py-2 dark:border-zinc-700 dark:bg-zinc-900" value={equipoMarcadoVisible} onChange={(event) => setEquipoMarcado(Number(event.target.value))}>
                {locatedIds.map((id) => {
                  const equipo = equipos.get(id);
                  return <option key={id} value={id}>{equipo?.codigoQR ?? equipo?.nombre ?? etiquetaCortaEquipo()}</option>;
                })}
              </select>
            </label>
            <button type="button" className="rounded-lg border px-3 py-2 text-sm dark:border-zinc-700" onClick={() => setMarkRevision((value) => value + 1)}>
              Volver a marcar
            </button>
          </>
        )}
      </div>

      {error ? <p role="alert" className="text-sm text-red-700">{error}</p> : laboratorio ? (
        <div className="space-y-3 rounded-2xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950">
          <MiniPlano
            key={markRevision}
            laboratorio={laboratorio}
            modo={modo}
            equipoMarcado={equipoMarcadoVisible}
            equiposResaltados={modo === "ver" ? affectedIds : []}
            seleccion={seleccion}
            onSeleccionar={setSeleccion}
            tamano={tamano}
            hrefEquipo={modo === "ver" ? (equipoId) => hrefDetalleEquipo(equipoId, true) : undefined}
          />
          <div aria-live="polite" className="flex flex-wrap items-center gap-3 text-sm text-zinc-600 dark:text-zinc-300">
            <span>{seleccion.length} {seleccion.length === 1 ? "equipo seleccionado" : "equipos seleccionados"}{seleccion.length ? `: ${etiquetasSeleccionadas.join(", ")}` : ""}</span>
            {seleccion.length > 0 && <button type="button" className="rounded-md border px-2 py-1 dark:border-zinc-700" onClick={() => setSeleccion([])}>Limpiar</button>}
          </div>
        </div>
      ) : <p className="text-sm text-zinc-600">No hay laboratorios disponibles.</p>}
    </main>
  );
}
