"use client";
import { useEffect, useState } from "react";
import { useSession } from "next-auth/react";
import { apiFetch } from "@/lib/api/client";
import MiniPlano, { type MiniPlanoModo } from "@/components/laboratorios/MiniPlano";

type Lab = { id: number; nombre: string; layoutJson?: unknown; equipos?: { id: number; codigoQR?: string; tipo?: { nombre?: string } }[] };
const MODOS: MiniPlanoModo[] = ["ver", "marcar", "uno", "varios"];
export default function MiniPlanoDemoPage() {
  const { data: session, status } = useSession();
  const [labs, setLabs] = useState<Lab[]>([]); const [labId, setLabId] = useState<number>(); const [mode, setMode] = useState<MiniPlanoModo>("ver"); const [selection, setSelection] = useState<number[]>([]); const [error, setError] = useState("");
  useEffect(() => { apiFetch("/api/laboratorios", { cache: "no-store" }).then(async (res) => { if (!res.ok) throw new Error("No se pudieron cargar laboratorios"); const items = await res.json(); setLabs(Array.isArray(items) ? items : items.laboratorios ?? []); setLabId((Array.isArray(items) ? items : items.laboratorios ?? [])[0]?.id); }).catch((e) => setError(e.message)); }, []);
  useEffect(() => { if (!labId) return; apiFetch(`/api/laboratorios/${labId}`, { cache: "no-store" }).then(async (res) => { if (!res.ok) return; const item = await res.json(); setLabs((current) => current.map((lab) => lab.id === item.id ? item : lab)); }).catch(() => {}); }, [labId]);
  if (status === "loading") return <main className="p-6">Cargando sesión…</main>;
  if ((session?.user as { rol?: string } | undefined)?.rol !== "ADMIN") return <main className="p-6">Acceso restringido a administradores.</main>;
  const lab = labs.find((item) => item.id === labId);
  return <main className="mx-auto max-w-4xl space-y-5 p-4 sm:p-6"><header><p className="text-sm font-medium text-sky-700 dark:text-sky-300">QA interno</p><h1 className="text-2xl font-bold text-zinc-900 dark:text-white">Demostración de MiniPlano</h1><p className="mt-1 text-sm text-zinc-600 dark:text-zinc-300">Prueba los modos de lectura, marcado y selección antes de integrarlo en flujos.</p></header>
    <div className="flex flex-wrap gap-3"><label className="text-sm">Laboratorio<select className="ml-2 rounded-lg border bg-white px-3 py-2 dark:border-zinc-700 dark:bg-zinc-900" value={labId ?? ""} onChange={(e) => setLabId(Number(e.target.value))}>{labs.map((item) => <option key={item.id} value={item.id}>{item.nombre}</option>)}</select></label><label className="text-sm">Modo<select className="ml-2 rounded-lg border bg-white px-3 py-2 dark:border-zinc-700 dark:bg-zinc-900" value={mode} onChange={(e) => setMode(e.target.value as MiniPlanoModo)}>{MODOS.map((value) => <option key={value}>{value}</option>)}</select></label></div>
    {error ? <p role="alert" className="text-sm text-red-700">{error}</p> : lab ? <div className="rounded-2xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950"><MiniPlano laboratorio={lab} modo={mode} equipoMarcado={lab.equipos?.[0]?.id} seleccion={selection} equiposResaltados={selection} onSeleccionar={setSelection} /><p aria-live="polite" className="mt-3 text-sm text-zinc-600 dark:text-zinc-300">Selección: {selection.length ? selection.join(", ") : "ninguna"}</p></div> : <p className="text-sm text-zinc-600">No hay laboratorios disponibles.</p>}
  </main>;
}
