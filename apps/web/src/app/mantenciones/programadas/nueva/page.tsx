"use client";

import { esTicketCerrado } from "@/lib/tickets/estados";
import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { apiJson } from "@/lib/api/client";
import { publicarTicketMutado } from "@/lib/realtime/ticket-events";
import MiniPlano from "@/components/laboratorios/MiniPlano";
import { SkeletonForm } from "@/components/ui/Skeleton";
import SwitchSegmentado from "@/components/ui/SwitchSegmentado";
import { debeSerAlcanceCompleto, derivarUbicacionEquipo, etiquetaCortaEquipo, parsearLayoutMiniPlano, validarAlcanceConEquipos } from "@/lib/miniplano";
import { debeDeshabilitarAlcanceProgramado } from "@/lib/switch-segmentado";

type Opcion = { id: number; nombre: string };
type Equipo = {
  id: number;
  codigoQR?: string;
  tipo?: { nombre: string };
  marca?: { nombre: string };
  modelo?: { nombre: string };
};
type Origen = {
  id: number;
  laboratorioId: number;
  descripcion: string;
  categoriaMantencionId: number | null;
  alcanceEspacioCompleto: boolean;
  estado: string;
  tipo: string;
  mantencionesDerivadas?: { id: number }[];
  itemsEquipo: { equipoId: number; resultado: string }[];
};
const input =
  "mt-1 w-full rounded-xl border border-gray-300 bg-transparent p-2.5 focus:ring-2 focus:ring-[var(--brand-primary)]";
export default function NuevaProgramada() {
  const router = useRouter();
  const search = useSearchParams();
  const origenId = search.get("solicitudOrigenId");
  const { data: session, status } = useSession();
  const [labs, setLabs] = useState<Opcion[]>([]);
  const [categorias, setCategorias] = useState<Opcion[]>([]);
  const [equipos, setEquipos] = useState<Equipo[]>([]);
  const [layoutJson, setLayoutJson] = useState<unknown>(null);
  const [lab, setLab] = useState("");
  const [categoria, setCategoria] = useState("");
  const [periodo, setPeriodo] = useState("");
  const [descripcion, setDescripcion] = useState("");
  const [completo, setCompleto] = useState(true);
  const [ids, setIds] = useState<number[]>([]);
  const [origen, setOrigen] = useState<Origen | null>(null);
  const [cargando, setCargando] = useState(true);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");
  const [equiposCargando, setEquiposCargando] = useState(false);
  useEffect(() => {
    let vigente = true;
    void Promise.all([
      apiJson<Opcion[]>("/api/laboratorios"),
      apiJson<Opcion[]>("/api/mantenciones/categorias"),
      origenId
        ? apiJson<Origen>(`/api/tickets/${origenId}`)
        : Promise.resolve(null),
    ])
      .then(([l, c, o]) => {
        if (!vigente) return;
        setLabs(l);
        setCategorias(c);
        if (o) {
          if (
            o.mantencionesDerivadas?.length ||
            o.tipo !== "SOLICITUD" ||
            esTicketCerrado(o.estado) ||
            !o.laboratorioId ||
            !o.itemsEquipo.length ||
            o.itemsEquipo.some((i) => i.resultado !== "PENDIENTE")
          )
            throw new Error("Esta solicitud ya no se puede convertir");
          setOrigen(o);
          setLab(String(o.laboratorioId));
          setDescripcion(o.descripcion ?? "");
          setCategoria(
            o.categoriaMantencionId ? String(o.categoriaMantencionId) : "",
          );
          setCompleto(o.alcanceEspacioCompleto);
          setIds(o.itemsEquipo.map((i) => i.equipoId));
        }
      })
      .catch((e) => {
        if (vigente) setError(e.message);
      })
      .finally(() => {
        if (vigente) setCargando(false);
      });
    return () => {
      vigente = false;
    };
  }, [origenId]);
  useEffect(() => {
    let vigente = true;
    setEquipos([]);
    setLayoutJson(null);
    setEquiposCargando(false);
    if (!lab) return;
    setEquiposCargando(true);
    void apiJson<{ equipos: Equipo[]; layoutJson?: unknown }>(`/api/laboratorios/${lab}`)
      .then((l) => {
        if (vigente) {
          setEquipos(l.equipos ?? []);
          setLayoutJson(l.layoutJson ?? null);
        }
      })
      .catch((e) => {
        if (vigente) setError(e.message);
      })
      .finally(() => {
        if (vigente) setEquiposCargando(false);
      });
    return () => {
      vigente = false;
    };
  }, [lab]);
  const grid = parsearLayoutMiniPlano(layoutJson);
  const hayPlano = grid.some((row) => row.length > 0);
  const idsEnPlano = new Set(grid.flatMap((row) => row.flatMap((slot) => slot.equipoId ? [slot.equipoId] : [])));
  const equiposFueraDelPlano = equipos.filter((equipo) => !idsEnPlano.has(equipo.id));
  const equipoPorId = new Map(equipos.map((equipo) => [equipo.id, equipo]));
  const actualizarSeleccion = (seleccion: number[]) => {
    setIds(seleccion);
    if (debeSerAlcanceCompleto(seleccion, equipos.map((equipo) => equipo.id))) setCompleto(true);
  };
  async function guardar(e: React.FormEvent) {
    e.preventDefault();
    setGuardando(true);
    setError("");
    try {
      const result = await apiJson<{ ticket: { id: number } }>(
        "/api/mantenciones-programadas",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            laboratorioId: Number(lab),
            categoriaMantencionId: Number(categoria),
            periodo,
            descripcion,
            alcanceEspacioCompleto: completo,
            equipoIds: completo ? [] : ids,
            ...(origenId ? { solicitudOrigenId: Number(origenId) } : {}),
          }),
        },
      );
      publicarTicketMutado(true, result.ticket.id, ["created"]);
      if (origenId) publicarTicketMutado(true, Number(origenId), ["closed"]);
      router.push(`/mantenciones/programadas/${result.ticket.id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo guardar");
      setGuardando(false);
    }
  }
  if (status === "loading" || cargando) return <main className="mx-auto max-w-3xl space-y-5 p-4" aria-busy="true" aria-label="Cargando…"><SkeletonForm fields={6} /></main>;
  if ((session?.user as { rol?: string } | undefined)?.rol !== "ADMIN")
    return (
      <p className="p-6">
        Solo el administrador puede crear mantenciones programadas.
      </p>
    );
  return (
    <main className="mx-auto max-w-3xl space-y-5 p-4">

      <h1 className="text-2xl font-bold">
        {origenId
          ? `Convertir solicitud #${origenId} en mantención`
          : "Nueva mantención programada"}
      </h1>
      {origenId && (
        <p className="rounded-xl border p-4 text-sm">
          Se conservarán los equipos de la solicitud. Al crear la mantención, la
          solicitud original quedará cerrada y enlazada.
        </p>
      )}
      {error && (
        <p role="alert" className="text-red-600">
          {error}
        </p>
      )}
      <form
        onSubmit={guardar}
        className="space-y-5 rounded-xl border border-gray-200 bg-white p-5 dark:border-zinc-700 dark:bg-zinc-800"
      >
        <label className="block text-sm font-medium">
          Laboratorio
          <select
            required
            className={input}
            value={lab}
            disabled={!!origenId || guardando}
            onChange={(e) => {
              setLab(e.target.value);
              setIds([]);
              setCompleto(true);
            }}
          >
            <option value="">Elige un laboratorio</option>
            {labs.map((l) => (
              <option key={l.id} value={l.id}>
                {l.nombre}
              </option>
            ))}
          </select>
        </label>
        <fieldset disabled={!!origenId || guardando}>
          <legend className="mb-2 text-sm font-medium">Alcance</legend>
          <SwitchSegmentado etiqueta="Alcance" valor={completo ? "completo" : "algunos"} onChange={(value) => {
            if (value === "algunos" && completo) setIds([]);
            setCompleto(value === "completo");
          }} opciones={[{ valor: "completo", etiqueta: "Todo el laboratorio" }, { valor: "algunos", etiqueta: "Algunos equipos" }]} disabled={debeDeshabilitarAlcanceProgramado(Boolean(lab), origenId, guardando)} />
        </fieldset>
        {lab && (
          <div>
              {completo && <p className="mb-2 text-sm text-gray-500">{equiposCargando ? "Cargando equipos…" : `${equipos.length} equipos incluidos`}</p>}
            {hayPlano && (
              <MiniPlano
                laboratorio={{ id: Number(lab), nombre: labs.find((item) => String(item.id) === lab)?.nombre, layoutJson, equipos }}
                modo={completo || origenId ? "ver" : "varios"}
                incluirTodos={completo}
                tonoResaltado="primario"
                equiposResaltados={origenId ? ids : []}
                seleccion={ids}
                onSeleccionar={actualizarSeleccion}
                tamano="medio"
                etiquetaAccesible={`Seleccionar equipos para mantención en ${labs.find((item) => String(item.id) === lab)?.nombre ?? "el laboratorio"}`}
              />
            )}
            {!completo && !equiposCargando && !hayPlano && (
              <p className="mb-2 text-xs text-gray-500 dark:text-gray-400">Este laboratorio no tiene plano disponible; usa la lista de equipos.</p>
            )}
            {!completo && (equiposFueraDelPlano.length > 0 || !hayPlano) && (
              <details className="mt-3" open={!hayPlano}>
                    <summary className="cursor-pointer text-sm font-medium text-[var(--brand-primary)]">
                  {hayPlano ? `Elegir entre ${equiposFueraDelPlano.length} equipos sin ubicar` : "Elegir equipos de la lista"}
                </summary>
                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  {(hayPlano ? equiposFueraDelPlano : equipos)
                    .filter((equipo) => !origen || ids.includes(equipo.id))
                    .map((equipo) => (
                      <label key={equipo.id} className="flex items-start gap-2 rounded-lg border p-3 text-sm">
                        <input
                          type="checkbox"
                          disabled={!!origenId || guardando}
                          checked={ids.includes(equipo.id)}
                          onChange={(event) => actualizarSeleccion(event.target.checked
                            ? [...new Set([...ids, equipo.id])]
                            : ids.filter((id) => id !== equipo.id))}
                        />
                        <span>
                          {[equipo.tipo?.nombre, equipo.marca?.nombre, equipo.modelo?.nombre].filter(Boolean).join(" ") || "Equipo"}
                          <span className="block text-xs text-gray-500">{equipo.codigoQR ? etiquetaCortaEquipo(equipo.codigoQR) : "Sin código QR"}</span>
                        </span>
                      </label>
                    ))}
                </div>
              </details>
            )}
            {!completo && <div aria-live="polite" className="mt-3 flex flex-wrap items-center gap-3 text-sm text-gray-600 dark:text-gray-300">
              <span>{ids.length} {ids.length === 1 ? "equipo seleccionado" : "equipos seleccionados"}</span>
              {!origenId && ids.length > 0 && <button type="button" className="rounded-md border px-2 py-1 text-xs dark:border-zinc-600" onClick={() => setIds([])}>Limpiar</button>}
              {ids.length > 0 && <details className="text-xs"><summary className="cursor-pointer">Ver cuáles</summary><ul className="mt-1 space-y-1">{ids.map((id) => {
                const equipo = equipoPorId.get(id);
                const ubicacion = derivarUbicacionEquipo(layoutJson, id);
                return <li key={id}>{equipo?.tipo?.nombre ?? "Equipo"} · {equipo?.codigoQR ? etiquetaCortaEquipo(equipo.codigoQR) : "PC"}{ubicacion ? ` · Fila ${ubicacion.fila}, pos. ${ubicacion.posicion}` : " · Sin ubicar"}</li>;
              })}</ul></details>}
            </div>}
          </div>
        )}
        <label className="block text-sm font-medium">
          Período
          <input
            required
            maxLength={80}
            placeholder="Ej. 2027-1"
            className={input}
            value={periodo}
            onChange={(e) => setPeriodo(e.target.value)}
          />
        </label>
        <label className="block text-sm font-medium">
          Categoría
          <select
            required
            className={input}
            value={categoria}
            onChange={(e) => setCategoria(e.target.value)}
          >
            <option value="">Elige una categoría</option>
            {categorias.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nombre}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-sm font-medium">
          Descripción
          <textarea
            required
            maxLength={1000}
            rows={4}
            className={input}
            value={descripcion}
            onChange={(e) => setDescripcion(e.target.value)}
          />
        </label>
        <button
          disabled={
            guardando ||
            equiposCargando ||
            !lab ||
            !categoria ||
            !periodo.trim() ||
            !descripcion.trim() ||
            !validarAlcanceConEquipos(completo, ids) ||
            (!!origenId && !origen)
          }
          className="rounded-xl bg-[var(--brand-primary)] px-5 py-2.5 text-white disabled:opacity-50"
        >
          {guardando
            ? "Creando…"
            : origenId
              ? "Crear mantención y cerrar solicitud"
              : "Crear mantención programada"}
        </button>
      </form>
    </main>
  );
}
