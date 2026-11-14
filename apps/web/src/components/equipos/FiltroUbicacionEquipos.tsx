"use client";

import {
  SIN_UBICACION,
  cambiarPiso,
  etiquetaSala,
  salasDisponibles,
  type FiltroUbicacion,
  type PisoUbicacion,
} from "@/lib/equipos/ubicacion";

const SELECT =
  "w-full px-3 py-2 border border-gray-300 dark:border-zinc-600 rounded-lg focus:ring-2 focus:ring-[var(--brand-primary)] focus:border-transparent dark:bg-zinc-700 dark:text-white";

/** Dos listas, Piso y Sala; la sala se acota al piso elegido. */
export default function FiltroUbicacionEquipos({
  pisos,
  valor,
  onChange,
}: {
  pisos: PisoUbicacion[];
  valor: FiltroUbicacion;
  onChange: (valor: FiltroUbicacion) => void;
}) {
  if (!pisos.length) return null;

  const salas = salasDisponibles(pisos, valor.piso);

  return (
    <>
      <div className="md:w-44">
        <select
          aria-label="Filtrar por piso"
          value={valor.piso}
          onChange={(evento) => onChange(cambiarPiso(valor, evento.target.value, pisos))}
          className={SELECT}
        >
          <option value="">Todos los pisos</option>
          {pisos.map((piso) => (
            <option key={piso.id} value={String(piso.id)}>
              {piso.nombre}
            </option>
          ))}
        </select>
      </div>

      <div className="md:w-48">
        <select
          aria-label="Filtrar por sala"
          value={valor.sala}
          onChange={(evento) => onChange({ ...valor, sala: evento.target.value })}
          className={SELECT}
        >
          <option value="">Todas las salas</option>
          {salas.map((sala) => (
            <option key={sala.id} value={String(sala.id)}>
              {etiquetaSala(sala)}
            </option>
          ))}
          <option value={SIN_UBICACION}>Sin ubicación</option>
        </select>
      </div>
    </>
  );
}
