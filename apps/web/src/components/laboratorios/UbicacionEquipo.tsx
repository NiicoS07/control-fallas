"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { MapPin } from "lucide-react";
import MiniPlano from "@/components/laboratorios/MiniPlano";
import { apiFetch } from "@/lib/api/client";
import { derivarUbicacionEquipo, resolverEstadoUbicacionEquipo, type MiniPlanoEquipo } from "@/lib/miniplano";

interface EspacioEquipo {
  id: number;
  nombre: string;
  piso?: { nombre: string } | null;
}

interface EquipoUbicacion {
  id: number;
  codigoQR?: string | null;
  estadoOperativo: string;
  laboratorio?: EspacioEquipo | null;
  aula?: EspacioEquipo | null;
}

interface LaboratorioLayout extends EspacioEquipo {
  layoutJson?: unknown;
  equipos?: MiniPlanoEquipo[];
}

export default function UbicacionEquipo({ equipo }: { equipo: EquipoUbicacion }) {
  const { data: session } = useSession();
  const rol = (session?.user as { rol?: string } | undefined)?.rol;
  const esAdmin = rol === "ADMIN";
  const puedeVerPorUbicar = esAdmin || rol === "SOPORTE_TECNICO";
  const [laboratorio, setLaboratorio] = useState<LaboratorioLayout | null>(null);
  const [cargaFallida, setCargaFallida] = useState(false);

  useEffect(() => {
    if (!equipo.laboratorio?.id || equipo.estadoOperativo === "DADO_BAJA") return;
    let activa = true;
    setLaboratorio(null);
    setCargaFallida(false);
    apiFetch(`/api/laboratorios/${equipo.laboratorio.id}`, { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error("No se pudo cargar el plano");
        const data: LaboratorioLayout = await response.json();
        if (activa) setLaboratorio(data);
      })
      .catch(() => { if (activa) setCargaFallida(true); });
    return () => { activa = false; };
  }, [equipo.laboratorio?.id, equipo.estadoOperativo]);

  const laboratorioId = equipo.laboratorio?.id;
  const estado = resolverEstadoUbicacionEquipo({
    equipoId: equipo.id,
    estadoOperativo: equipo.estadoOperativo,
    laboratorioId,
    layoutJson: laboratorio?.layoutJson,
  });
  const ubicacion = laboratorio ? derivarUbicacionEquipo(laboratorio.layoutJson, equipo.id) : null;
  const linkLaboratorio = laboratorioId ? `/laboratorios/${laboratorioId}?equipo=${equipo.id}&marca=info` : undefined;

  return (
    <section className="space-y-2 border-t border-gray-200 pt-3 dark:border-zinc-700" aria-labelledby={`ubicacion-equipo-${equipo.id}`}>
      <h3 id={`ubicacion-equipo-${equipo.id}`} className="flex items-center gap-2 text-sm font-semibold text-gray-800 dark:text-gray-100">
        <MapPin aria-hidden="true" className="h-4 w-4 text-gray-500" />
        Ubicación
      </h3>

      {equipo.estadoOperativo === "DADO_BAJA" ? (
        <p className="text-sm text-gray-600 dark:text-gray-300">Este equipo está dado de baja; no se muestra en el plano.</p>
      ) : laboratorioId ? (
        <>
          <p className="font-medium text-gray-900 dark:text-white">
            {estado === "sin-plano" && linkLaboratorio ? (
              <Link href={linkLaboratorio} className="hover:underline">{laboratorio?.nombre ?? equipo.laboratorio?.nombre}</Link>
            ) : (laboratorio?.nombre ?? equipo.laboratorio?.nombre)}
            {(laboratorio?.piso?.nombre ?? equipo.laboratorio?.piso?.nombre) && (
              <span className="ml-1 text-xs font-normal text-gray-500">· {laboratorio?.piso?.nombre ?? equipo.laboratorio?.piso?.nombre}</span>
            )}
          </p>
          {cargaFallida ? (
            <p className="text-xs text-gray-500 dark:text-gray-400">No se pudo cargar el plano ahora.</p>
          ) : !laboratorio ? (
            <p role="status" className="text-xs text-gray-500 dark:text-gray-400">Cargando ubicación del equipo…</p>
          ) : estado === "sin-plano" ? (
            <div className="space-y-2">
              <p className="text-sm text-gray-600 dark:text-gray-300">Este laboratorio no tiene plano.</p>
              {puedeVerPorUbicar && <Link href="/equipos/por-ubicar" className="text-xs font-medium text-[var(--brand-primary)] hover:underline">Ver equipos por ubicar</Link>}
            </div>
          ) : estado === "sin-ubicar" ? (
            <div className="space-y-2">
              <p className="rounded-md bg-amber-50 px-2 py-1.5 text-xs text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">Sin ubicar en el plano.</p>
              <div className="flex flex-wrap gap-3">{puedeVerPorUbicar && <Link href="/equipos/por-ubicar" className="text-xs font-medium text-[var(--brand-primary)] hover:underline">Ver equipos por ubicar</Link>}{esAdmin && <Link href={`/admin/laboratorios/${laboratorioId}/layout`} className="text-xs font-medium text-[var(--brand-primary)] hover:underline">Editar plano del laboratorio</Link>}</div>
            </div>
          ) : ubicacion ? (
            <>
              <p className="text-sm text-gray-600 dark:text-gray-300">Fila {ubicacion.fila}, posición {ubicacion.posicion}</p>
              <MiniPlano
                laboratorio={laboratorio}
                modo="marcar"
                equipoMarcado={equipo.id}
                equiposResaltados={[equipo.id]}
                tamano="mini"
                marcaEstatica
                tonoResaltado="primario"
                etiquetaAccesible={`Plano de ${laboratorio.nombre} con ${equipo.codigoQR ?? "este equipo"} resaltado`}
                enlacePlano={linkLaboratorio ? {
                  href: linkLaboratorio,
                  etiqueta: `Ver ${equipo.codigoQR ?? "equipo"} en el laboratorio ${laboratorio.nombre}`,
                } : undefined}
              />
            </>
          ) : null}
          {linkLaboratorio && <Link href={linkLaboratorio} className="inline-flex text-xs font-medium text-[var(--brand-primary)] hover:underline">Ver en el laboratorio</Link>}
        </>
      ) : equipo.aula ? (
        <p className="text-sm text-gray-700 dark:text-gray-300">Asignado al aula {equipo.aula.nombre}</p>
      ) : (
        <div className="space-y-1">
          <p className="text-sm text-gray-600 dark:text-gray-300">Sin laboratorio asignado.</p>
          <div className="flex gap-3">{puedeVerPorUbicar && <Link href="/equipos/por-ubicar" className="text-xs font-medium text-[var(--brand-primary)] hover:underline">Ver equipos por ubicar</Link>}{esAdmin && <Link href="/admin/equipos" className="text-xs font-medium text-[var(--brand-primary)] hover:underline">Ir a gestión de equipos</Link>}</div>
        </div>
      )}
    </section>
  );
}
