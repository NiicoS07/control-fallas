"use client";

import { useEffect, useMemo, useState } from "react";
import { useSession } from "next-auth/react";
import Link from "next/link";
import MiniPlano from "@/components/laboratorios/MiniPlano";
import PlanoSkeleton from "@/components/laboratorios/PlanoSkeleton";
import { apiFetch } from "@/lib/api/client";
import { idsEquiposAfectadosTicket, parsearLayoutMiniPlano, type MiniPlanoEquipo } from "@/lib/miniplano";
import { hrefDetalleEquipo } from "@/lib/equipo-enlace";

interface EquipoTicket {
  id: number;
  codigoQR?: string | null;
  tipo?: { nombre?: string | null; icono?: string | null } | null;
  marca?: { nombre?: string | null } | null;
  modelo?: { nombre?: string | null } | null;
}

interface ItemTicket {
  equipoId: number;
  resultado?: string | null;
  estado?: string | null;
  equipo?: EquipoTicket | null;
}

interface LaboratorioTicket {
  id: number;
  nombre: string;
  numero?: string | null;
  layoutJson?: unknown;
}

export default function TicketPlanoAfectados({
  laboratorioId,
  items,
}: {
  laboratorioId: number | null;
  items: ItemTicket[];
  tipoTicket: string;
}) {
  const { data: session } = useSession();
  const esAdmin = (session?.user as { rol?: string } | undefined)?.rol === "ADMIN";
  const [laboratorio, setLaboratorio] = useState<LaboratorioTicket | null>(null);
  const [falloCarga, setFalloCarga] = useState(false);
  const idsAfectados = useMemo(() => idsEquiposAfectadosTicket(items), [items]);
  const equiposMapa: MiniPlanoEquipo[] = useMemo(() => items.map((item) => item.equipo ?? { id: item.equipoId }), [items]);

  useEffect(() => {
    setLaboratorio(null);
    setFalloCarga(false);
    if (!laboratorioId) return;
    let vigente = true;
    apiFetch(`/api/laboratorios/${laboratorioId}`, { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error("No se pudo cargar el laboratorio");
        const value: LaboratorioTicket = await response.json();
        if (vigente) setLaboratorio(value);
      })
      .catch(() => { if (vigente) setFalloCarga(true); });
    return () => { vigente = false; };
  }, [laboratorioId]);

  const linkLaboratorio = laboratorioId
    ? `/laboratorios/${laboratorioId}${idsAfectados.length ? `?equipos=${idsAfectados.join(",")}&marca=info` : ""}`
    : undefined;
  const hayPlano = parsearLayoutMiniPlano(laboratorio?.layoutJson).some((row) => row.length > 0);

  return (
    <section className="mb-6 space-y-4 rounded-xl border border-gray-200 bg-white p-4 shadow-sm dark:border-zinc-700 dark:bg-zinc-800 sm:p-6" aria-labelledby="ubicacion-ticket-heading">
      <h2 id="ubicacion-ticket-heading" className="text-lg font-semibold text-gray-900 dark:text-white">Ubicación y equipos afectados</h2>
      <div className="flex items-start gap-3">
        <div>
          <p className="text-sm font-medium text-gray-500 dark:text-gray-400">Ubicación</p>
          {laboratorioId ? (
            laboratorio ? (
              <Link href={`/laboratorios/${laboratorio.id}`} className="font-medium text-gray-900 hover:underline dark:text-white">
                {laboratorio.nombre}{laboratorio.numero ? ` · ${laboratorio.numero}` : ""}
              </Link>
            ) : (
              falloCarga ? <p className="font-medium text-gray-900 dark:text-white">Laboratorio</p> : <span aria-hidden="true" className="skeleton-shimmer mt-1 block h-5 w-36 rounded" />
            )
          ) : <p className="font-medium text-gray-900 dark:text-white">Sin laboratorio asignado</p>}
        </div>
      </div>

      <div className="grid min-w-0 gap-5 lg:grid-cols-[minmax(0,1.4fr)_minmax(260px,0.6fr)] lg:items-start">
      <div className="min-w-0">
      {!laboratorio && laboratorioId && !falloCarga && <PlanoSkeleton columnas={5} filas={2} tamano="grande" huecos={[3, 8]} />}
      {laboratorio && hayPlano && idsAfectados.length > 0 && (
        <MiniPlano
          laboratorio={{ ...laboratorio, equipos: equiposMapa }}
          modo="ver"
          equiposResaltados={idsAfectados}
          tamano="grande"
          tonoResaltado="primario"
          anilloPermanente
          etiquetaAccesible={`Plano de ${laboratorio.nombre} con ${idsAfectados.length} equipos afectados resaltados`}
          hrefEquipo={(equipoId) => hrefDetalleEquipo(equipoId, esAdmin)}
          onEquipoClick={(equipoId) => document.getElementById(`ticket-equipo-${equipoId}`)?.scrollIntoView({ behavior: "smooth", block: "center" })}
        />
      )}
      {laboratorio && !hayPlano && <p className="text-xs text-gray-500 dark:text-gray-400">Este laboratorio no tiene plano; consulta los equipos en la lista.</p>}

      {falloCarga && laboratorioId && (
        <p className="text-xs text-gray-500 dark:text-gray-400">No se pudo cargar el plano; puedes consultar los equipos en la lista.</p>
      )}
      {!laboratorioId && <p className="text-xs text-gray-500 dark:text-gray-400">El ticket no tiene un laboratorio asociado.</p>}
      </div>
      <div className="space-y-2">
        <p className="text-sm font-medium text-gray-700 dark:text-gray-300">Equipos afectados ({items.length})</p>
        {items.length ? (
          <ul className="grid min-w-0 gap-2">
            {items.map((item) => {
              const equipo = item.equipo;
              return (
                <li key={item.equipoId} id={`ticket-equipo-${item.equipoId}`}>
                  <Link href={hrefDetalleEquipo(item.equipoId, esAdmin)!} className="block min-w-0 rounded-lg border border-gray-200 p-2 text-sm hover:bg-gray-50 dark:border-zinc-700 dark:hover:bg-zinc-700/50">
                    <span className="block truncate font-medium text-gray-900 dark:text-white">
                      {[equipo?.tipo?.nombre, equipo?.marca?.nombre, equipo?.modelo?.nombre].filter(Boolean).join(" ") || "Equipo"}
                    </span>
                    <span className="block break-all text-xs text-gray-500 dark:text-gray-400">{equipo?.codigoQR || "Sin código QR"}</span>
                    {(item.resultado || item.estado) && <span className="mt-1 inline-block rounded-full bg-gray-100 px-2 py-0.5 text-xs text-gray-700 dark:bg-zinc-700 dark:text-gray-200">{(item.resultado ?? item.estado)?.replace(/_/g, " ")}</span>}
                  </Link>
                </li>
              );
            })}
          </ul>
        ) : <p className="text-sm text-gray-500 dark:text-gray-400">No hay equipos afectados registrados.</p>}
      </div>
      </div>

      {linkLaboratorio && (
        <Link href={linkLaboratorio} className="inline-flex text-sm font-medium text-[var(--brand-primary)] hover:underline">
          Ver en el laboratorio
        </Link>
      )}
    </section>
  );
}
