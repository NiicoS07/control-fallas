"use client";

import { useEffect, useRef, useState } from "react";

type Estado = "ok" | "warn" | "down";

interface Laboratorio {
  id: number;
  nombre: string;
  numero?: string;
}

interface Piso {
  layoutJson: Casilla[][];
  id: number;
  nombre: string;
  laboratorios: Laboratorio[];
}

interface Casilla {
  bloqueado: any;
  id?: string | number;
  label?: string;
  labId?: number | null;
  x?: number;
  y?: number;
  sala?: string;
  estado?: Estado;
  issues?: string[];
}

export default function MapaPisos() {
  const [pisos, setPisos] = useState<Piso[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<Casilla | null>(null);

  const bcRef = useRef<BroadcastChannel | null>(null);

  // Helpers para nombres (siempre desde la lista de labs del piso)
  function getLabById(piso: Piso, labId?: number | null) {
    if (!labId) return null;
    return piso.laboratorios?.find((l) => l.id === labId) ?? null;
  }
  function splitName(n?: string) {
    if (!n) return ["Lab", ""];
    const parts = n.trim().split(/\s+/);
    return [parts[0] ?? "Lab", parts[1] ?? ""];
  }

  useEffect(() => {
    let mounted = true;

    async function fetchPisos() {
      try {
        const res = await fetch("/api/pisos", { cache: "no-store" });
        const data = await res.json();
        if (!mounted) return;

        // Normaliza en memoria: quita labNombre heredado si existiera
        for (const p of data as Piso[]) {
          if (!p.layoutJson) continue;
          for (const fila of p.layoutJson) {
            for (const celda of fila) {
              // @ts-ignore
              if ("labNombre" in celda) delete (celda as any).labNombre;
            }
          }
        }

        setPisos(data);
      } catch (error) {
        console.error("Error al obtener pisos:", error);
      } finally {
        if (mounted) setLoading(false);
      }
    }

    fetchPisos();

    // Refetch al volver el foco (p.ej. al volver desde Gestión)
    const onVis = () => {
      if (document.visibilityState === "visible") fetchPisos();
    };
    document.addEventListener("visibilitychange", onVis);

    // Listener de BroadcastChannel
    if (typeof window !== "undefined") {
      bcRef.current = new BroadcastChannel("labs");
      bcRef.current.onmessage = (e) => {
        if (e?.data?.type === "labs-updated") fetchPisos();
      };
    }

    return () => {
      mounted = false;
      document.removeEventListener("visibilitychange", onVis);
      bcRef.current?.close();
      bcRef.current = null;
    };
  }, []);

  function renderPlano(piso: Piso) {
    const layout = piso.layoutJson;
    if (!layout || layout.length === 0) {
      return (
        <p className="text-gray-500 text-sm">Este piso no tiene layout definido.</p>
      );
    }

    const countLabs = layout.flat().filter((c) => c.labId).length;

    return (
      <section key={piso.id} className="bg-white rounded-xl shadow p-4 flex flex-col gap-3">
        <div className="flex items-center justify-between mb-2">
          <h3 className="font-semibold">{piso.nombre}</h3>
          <span className="text-sm bg-gray-100 px-2 py-1 rounded">
            {countLabs} laboratorios
          </span>
        </div>

        {/* Render del layout real */}
        <div className="w-full relative overflow-x-auto overflow-y-hidden min-h-fit max-h-none">
          <div className="flex flex-col gap-2 min-w-max px-1 pt-2 pb-2">
            {countLabs === 0 ? (
              <div className="flex flex-col items-center justify-center h-48">
                <p className="text-gray-500 mb-3 text-sm text-center">
                  No hay laboratorios asignados a este piso.
                </p>
                <button
                  onClick={() => (window.location.href = "/admin/laboratorios")}
                  className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white text-sm rounded-lg shadow-sm transition"
                >
                  Asignar laboratorio
                </button>
              </div>
            ) : (
              layout.map((fila, y) => (
                <div key={y} className="flex justify-center gap-2 sm:gap-3">
                  {fila.map((c, x) => {
                    const estado: Estado =
                      (x + y) % 3 === 0 ? "ok" : (x + y) % 2 === 0 ? "warn" : "down";

if (c.bloqueado) {
  return (
    <div
      key={`${x}-${y}`}
      className="w-[2.8rem] h-[2.8rem] sm:w-14 sm:h-14 md:w-[4.5rem] md:h-[4.5rem] lg:w-[5rem] lg:h-[5rem]
      bg-gray-300 border border-gray-400 rounded-md flex items-center justify-center text-[0.55rem] sm:text-xs font-medium text-gray-700"
    >
      {c.label || "Bloqueado"}
    </div>
  );
}





                    if (!c.labId) {
                      return (
                        <div
                          key={`${x}-${y}`}
                          className="w-[2.8rem] h-[2.8rem] sm:w-14 sm:h-14 md:w-[4.5rem] md:h-[4.5rem] lg:w-[5rem] lg:h-[5rem]
                          bg-gray-50 border border-gray-200 rounded-md shadow-inner opacity-70"
                        />
                      );
                    }

                    const lab = getLabById(piso, c.labId);
                    const [n1, n2] = splitName(lab?.nombre);

                    return (
                      <button
                        key={c.id || `${x}-${y}`}
                        onClick={() =>
                          setSelected({
                            bloqueado: c.bloqueado,
                            id: c.labId || 0,
                            sala: lab?.nombre || c.label,
                            estado,
                            issues:
                              estado === "ok"
                                ? []
                                : estado === "warn"
                                ? ["Revisión pendiente"]
                                : ["Error crítico detectado"],
                          })
                        }
                        className={`w-[2.8rem] h-[2.8rem] sm:w-14 sm:h-14 md:w-[4.5rem] md:h-[4.5rem] lg:w-[5rem] lg:h-[5rem]
                          rounded-lg font-semibold border flex flex-col items-center justify-center
                          text-[0.48rem] sm:text-[0.6rem] md:text-xs lg:text-sm leading-tight text-center
                          ${
                            estado === "ok"
                              ? "bg-green-50 border-green-300 text-green-700"
                              : estado === "warn"
                              ? "bg-yellow-50 border-yellow-300 text-yellow-800"
                              : "bg-red-50 border-red-300 text-red-800"
                          }
                          ${selected?.id === c.labId ? "ring-2 ring-red-600" : ""}
                          hover:scale-[1.04] hover:z-10 relative transition-transform duration-150 ease-out
                        `}
                      >
                        <div className="flex flex-col items-center justify-center leading-tight text-center">
                          <span className="font-medium">{n1}</span>
                          <span className="text-[0.55rem] sm:text-[0.625rem] md:text-xs lg:text-sm">
                            {n2}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              ))
            )}
          </div>
        </div>
      </section>
    );
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64 text-gray-500">
        Cargando pisos...
      </div>
    );
  }

  if (pisos.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center h-64 border rounded-lg bg-gray-50">
        <p className="text-gray-600 mb-4">No existen pisos registrados.</p>
        <button
          onClick={() => (window.location.href = "/admin/pisos")}
          className="px-4 py-2 bg-red-600 text-white rounded-lg hover:bg-red-700"
        >
          Crear nuevo piso
        </button>
      </div>
    );
  }

  return (
    <>
      {pisos.map((piso) => (
        <div key={piso.id}>{renderPlano(piso)}</div>
      ))}

      {/* Modal detalle */}
      {selected && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50">
          <div className="bg-white p-6 rounded-lg shadow w-96 relative">
            <button
              onClick={() => setSelected(null)}
              className="absolute top-2 right-2 text-gray-500 hover:text-black"
            >
              ✕
            </button>
            <h4 className="font-bold text-lg mb-2">
              {selected.sala || "Laboratorio"} {selected.id ?? ""}
            </h4>
            <span
              className={`inline-block px-2 py-1 text-xs rounded mb-4 
                ${selected.estado === "ok" ? "bg-green-100 text-green-700" : ""}
                ${selected.estado === "warn" ? "bg-yellow-100 text-yellow-800" : ""}
                ${selected.estado === "down" ? "bg-red-100 text-red-800" : ""}`}
            >
              Estado:{" "}
              {selected.estado === "ok"
                ? "OK"
                : selected.estado === "warn"
                ? "Atención"
                : selected.estado === "down"
                ? "Crítico"
                : "Sin estado"}
            </span>

            <p className="font-medium">Fallas reportadas:</p>
            <ul className="list-disc list-inside text-sm text-gray-700 mb-4">
              {selected.issues && selected.issues.length > 0 ? (
                selected.issues.map((issue, i) => <li key={i}>{issue}</li>)
              ) : (
                <li className="text-gray-400">Sin fallas registradas.</li>
              )}
            </ul>
          </div>
        </div>
      )}
    </>
  );
}
