"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import MiniPlano from "@/components/laboratorios/MiniPlano";
import { apiFetch } from "@/lib/api/client";
import { idsEquiposAfectadosTicket, parsearLayoutMiniPlano, type MiniPlanoEquipo } from "@/lib/miniplano";
import { idsEquiposEnPlanoMantencion } from "@/lib/mantenciones/detalle";
import { hrefDetalleEquipo } from "@/lib/equipo-enlace";
import type { TicketDetalle } from "./ticket-detalle-types";

interface Laboratorio {
  id: number;
  nombre: string;
  numero?: string | null;
  layoutJson?: unknown;
  equipos?: MiniPlanoEquipo[];
}

/** Plano contextual de la mantención; si no existe plano mantiene el flujo de lista actual. */
export default function MantencionProgramadaPlano({ ticket }: { ticket: TicketDetalle }) {
  const { data: session } = useSession();
  const esAdmin = (session?.user as { rol?: string } | undefined)?.rol === "ADMIN";
  const [laboratorio, setLaboratorio] = useState<Laboratorio | null>(null);
  const ids = useMemo(() => idsEquiposAfectadosTicket(ticket.itemsEquipo ?? []), [ticket.itemsEquipo]);
  useEffect(() => {
    setLaboratorio(null);
    if (!ticket.laboratorioId) return;
    let vigente = true;
    apiFetch(`/api/laboratorios/${ticket.laboratorioId}`, { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) return;
        const value: Laboratorio = await response.json();
        if (vigente) setLaboratorio(value);
      }).catch(() => undefined);
    return () => { vigente = false; };
  }, [ticket.laboratorioId]);
  const layout = parsearLayoutMiniPlano(laboratorio?.layoutJson);
  const idsEnPlano = idsEquiposEnPlanoMantencion(ids, layout.flat().filter((slot) => slot.equipoId != null));
  const hayPlano = layout.some((fila) => fila.length > 0);
  if (!laboratorio || !hayPlano || idsEnPlano.length === 0) return null;
  const link = `/laboratorios/${laboratorio.id}?equipos=${idsEnPlano.join(",")}&marca=info`;
  return (
    <section className="space-y-4 rounded-xl border border-gray-200 bg-white p-5 dark:border-zinc-700 dark:bg-zinc-800" aria-labelledby="plano-mantencion-heading">
      <div>
        <h2 id="plano-mantencion-heading" className="text-lg font-semibold text-gray-900 dark:text-white">Plano del laboratorio</h2>
        <p className="text-sm text-gray-500 dark:text-gray-400">{laboratorio.nombre}{laboratorio.numero ? ` · ${laboratorio.numero}` : ""}</p>
      </div>
      <MiniPlano
        laboratorio={{ ...laboratorio, equipos: laboratorio.equipos ?? [] }}
        modo="ver"
        equiposResaltados={idsEnPlano}
        tonoResaltado="primario"
        tamano="grande"
        etiquetaAccesible={`Plano de ${laboratorio.nombre} con equipos de la mantención resaltados`}
        onEquipoClick={(equipoId) => document.getElementById(`mantencion-equipo-${equipoId}`)?.scrollIntoView({ behavior: "smooth", block: "center" })}
        hrefEquipo={(equipoId) => hrefDetalleEquipo(equipoId, esAdmin)}
      />
      <Link href={link} className="inline-flex text-sm font-medium text-[var(--brand-primary)] hover:underline">Ver en el laboratorio</Link>
    </section>
  );
}
