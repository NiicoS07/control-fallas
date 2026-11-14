"use client";

import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/api/client";
import type { PisoUbicacion } from "@/lib/equipos/ubicacion";

type RespuestaPiso = {
  id: number;
  nombre: string;
  laboratorios?: Array<{ id: number; nombre: string; numero?: string | null }>;
};

/**
 * Pisos con sus laboratorios para los filtros por ubicación. Si la carga falla
 * devuelve una lista vacía: el buscador sigue funcionando, solo sin ese filtro.
 */
export function usePisosUbicacion(): PisoUbicacion[] {
  const [pisos, setPisos] = useState<PisoUbicacion[]>([]);

  useEffect(() => {
    let vigente = true;
    apiFetch("/api/pisos", { cache: "no-store" })
      .then(async (respuesta) => {
        if (!respuesta.ok) return;
        const datos: RespuestaPiso[] = await respuesta.json();
        if (!vigente || !Array.isArray(datos)) return;
        setPisos(
          datos.map((piso) => ({
            id: piso.id,
            nombre: piso.nombre,
            laboratorios: (piso.laboratorios ?? []).map((lab) => ({
              id: lab.id,
              nombre: lab.nombre,
              numero: lab.numero ?? null,
            })),
          })),
        );
      })
      .catch(() => undefined);
    return () => {
      vigente = false;
    };
  }, []);

  return pisos;
}
