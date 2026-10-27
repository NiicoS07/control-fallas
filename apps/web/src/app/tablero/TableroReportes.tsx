"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useSession } from "next-auth/react";
import { AlertCircle, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { apiFetch, apiJson } from "@/lib/api/client";
import { useRealtimeSync } from "@/hooks/useRealtimeSync";
import { publicarTicketMutado } from "@/lib/realtime/ticket-events";
import { PRIORIDAD_LABEL, type PrioridadTicket } from "@/components/ui/ClasificacionTicket";
import TicketDetalleModal from "@/components/tickets/TicketDetalleModal";
import { ESTADOS_TABLERO, ordenarColumna, type EstadoTablero, type RolTablero, type TarjetaTablero } from "@/lib/tablero/columnas";
import {
  aConsulta,
  FILTROS_VACIOS,
  listarDescartados,
  normalizarFiltros,
  type FiltrosTablero as Filtros,
} from "@/lib/tablero/filtros";
import ColumnaTablero from "./ColumnaTablero";
import FiltrosTablero, { type OpcionEspacio } from "./FiltrosTablero";
import TarjetaTicket from "./TarjetaTicket";

/**
 * Tablero de reportes (RF041), de solo lectura (decisión del usuario,
 * 2026-10-26): las tarjetas no se arrastran. Los estados avanzan por el
 * proceso normal (la app móvil); el tablero es para ver y abrir el detalle.
 * El cambio de prioridad se conserva porque no es un cambio de estado.
 */

type ColumnaApi = {
  estado: EstadoTablero;
  tarjetas: TarjetaTablero[];
  total: number;
  recortada: boolean;
};

const COLUMNAS_VACIAS: ColumnaApi[] = ESTADOS_TABLERO.map((estado) => ({
  estado,
  tarjetas: [],
  total: 0,
  recortada: false,
}));

/** Aplica campos nuevos a una tarjeta y reordena su columna. */
function parchearTarjeta(
  columnas: ColumnaApi[],
  id: number,
  cambio: Partial<TarjetaTablero>,
): ColumnaApi[] {
  return columnas.map((columna) => {
    if (!columna.tarjetas.some((t) => t.id === id)) return columna;
    const tarjetas = columna.tarjetas.map((t) => (t.id === id ? { ...t, ...cambio } : t));
    return { ...columna, tarjetas: ordenarColumna(columna.estado, tarjetas) };
  });
}

export default function TableroReportes() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { data: session } = useSession();

  const usuario = session?.user as { id?: string; rol?: string } | undefined;
  const rol: RolTablero | null =
    usuario?.rol === "ADMIN" || usuario?.rol === "SOPORTE_TECNICO" ? usuario.rol : null;

  const { filtros, descartados } = useMemo(
    () => normalizarFiltros(new URLSearchParams(searchParams.toString())),
    [searchParams],
  );
  const consulta = useMemo(() => aConsulta(filtros), [filtros]);

  const [columnas, setColumnas] = useState<ColumnaApi[]>(COLUMNAS_VACIAS);
  const [espacios, setEspacios] = useState<OpcionEspacio[]>([]);
  const [cargando, setCargando] = useState(true);
  const [recargando, setRecargando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [prioridadEnCurso, setPrioridadEnCurso] = useState<number | null>(null);
  // El detalle se abre en un modal (tablero-modal-ticket), no navegando a
  // `/tickets/[id]`: el enlace a la página completa queda dentro del modal.
  const [ticketAbiertoId, setTicketAbiertoId] = useState<number | null>(null);
  /** Lo último que pasó, para el lector de pantalla (los `toast` no le llegan). */
  const [aviso, setAviso] = useState("");

  // Mientras se cambia una prioridad, el tablero no se redibuja debajo del
  // usuario: el cambio es optimista y una recarga a mitad de camino lo
  // pisaría.
  const ocupado = prioridadEnCurso !== null;
  const ocupadoRef = useRef(ocupado);
  ocupadoRef.current = ocupado;
  const recargaDiferida = useRef(false);
  /**
   * Número de la última petición disparada. `cargar` se llama desde tres lados
   * —montaje y cambio de filtro, tiempo real, y el final de un cambio de
   * prioridad— que pueden solaparse, y las respuestas no vuelven en orden. Sin
   * este sello, un GET viejo que llega tarde pinta sus columnas encima de las
   * del filtro nuevo: el tablero termina mostrando datos que no corresponden a
   * lo que dicen los controles ni la URL, y nada avisa.
   */
  const peticion = useRef(0);

  const cargar = useCallback(
    async (silencioso: boolean) => {
      const sello = ++peticion.current;
      const vigente = () => sello === peticion.current;
      if (silencioso) setRecargando(true);
      else setCargando(true);
      try {
        const datos = await apiJson<{ columnas: ColumnaApi[] }>(
          `/api/tickets/tablero${consulta ? `?${consulta}` : ""}`,
          { cache: "no-store" },
        );
        if (!vigente()) return;
        setColumnas(datos.columnas);
        setError(null);
      } catch (err: unknown) {
        if (!vigente()) return;
        setError(err instanceof Error ? err.message : "No se pudo cargar el tablero");
      } finally {
        // Solo la petición vigente apaga los indicadores: si los apagara una
        // que llegó tarde, el spinner se iría mientras la buena sigue en vuelo.
        if (vigente()) {
          setCargando(false);
          setRecargando(false);
        }
      }
    },
    [consulta],
  );

  /**
   * Pide una recarga, o la anota si el tablero está ocupado. Todas las recargas
   * que no son del usuario pasan por acá, así nunca salen dos a la vez: al
   * terminar un cambio de prioridad el tablero todavía está ocupado, así que
   * esta queda anotada y la dispara una sola vez el efecto de más abajo.
   */
  const pedirRecarga = useCallback(() => {
    if (ocupadoRef.current) {
      recargaDiferida.current = true;
      return;
    }
    void cargar(true);
  }, [cargar]);

  useEffect(() => {
    void cargar(false);
  }, [cargar]);

  // Un filtro imposible en la URL se ignora al leerlo; acá además se limpia la
  // URL, para que el error no vuelva en cada cambio y la dirección diga la
  // verdad. Va con `replace` porque es una corrección, no una navegación.
  useEffect(() => {
    if (!descartados.length) return;
    const limpia = aConsulta(filtros);
    router.replace(limpia ? `/tablero?${limpia}` : "/tablero", { scroll: false });
    const nombres = listarDescartados(descartados);
    const mensaje = `Se ignoró un filtro inválido en la dirección: ${nombres}.`;
    toast.warning(mensaje);
    setAviso(mensaje);
  }, [descartados, filtros, router]);

  // Las salas del filtro no dependen de los filtros, así que se piden una vez.
  useEffect(() => {
    let vigente = true;
    Promise.all([
      apiJson<Array<{ id: number; nombre: string; numero: string | null }>>("/api/laboratorios"),
      apiJson<Array<{ id: number; nombre: string; numero: string | null }>>("/api/aulas"),
    ])
      .then(([laboratorios, aulas]) => {
        if (!vigente) return;
        const nombrar = (e: { nombre: string; numero: string | null }) =>
          [e.nombre, e.numero].filter(Boolean).join(" ");
        setEspacios([
          ...laboratorios.map((lab) => ({ valor: `lab:${lab.id}`, etiqueta: nombrar(lab) })),
          ...aulas.map((aula) => ({ valor: `aula:${aula.id}`, etiqueta: nombrar(aula) })),
        ]);
      })
      .catch(() => {
        // Sin la lista el filtro de sala queda vacío, que es mejor que tumbar
        // el tablero entero por esto.
      });
    return () => {
      vigente = false;
    };
  }, []);

  useRealtimeSync("tickets-updated", () => {
    pedirRecarga();
  });

  useEffect(() => {
    if (!ocupado && recargaDiferida.current) {
      recargaDiferida.current = false;
      void cargar(true);
    }
  }, [ocupado, cargar]);

  // `push` y no `replace`: quien apila tres filtros y pulsa atrás espera
  // deshacer el último, no salir del tablero. Los `type="date"` solo emiten
  // `change` con la fecha completa, así que esto no inunda el historial.
  const cambiarFiltros = useCallback(
    (cambio: Partial<Filtros>) => {
      const siguiente = aConsulta({ ...filtros, ...cambio });
      router.push(siguiente ? `/tablero?${siguiente}` : "/tablero", { scroll: false });
    },
    [filtros, router],
  );

  /**
   * Avisa por los dos canales a la vez: el `toast`, que se ve, y la región
   * `aria-live`, que se oye.
   */
  const avisar = useCallback((tono: "exito" | "atencion" | "error", mensaje: string) => {
    if (tono === "exito") toast.success(mensaje);
    else if (tono === "atencion") toast.warning(mensaje);
    else toast.error(mensaje);
    setAviso(mensaje);
  }, []);

  const cambiarPrioridad = useCallback(
    async (tarjeta: TarjetaTablero, prioridad: PrioridadTicket) => {
      if (prioridad === tarjeta.prioridad) return;
      const foto = columnas;
      setColumnas(parchearTarjeta(columnas, tarjeta.id, { prioridad }));
      setPrioridadEnCurso(tarjeta.id);
      try {
        const response = await apiFetch(`/api/tickets/${tarjeta.id}/prioridad`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ prioridad }),
        });
        // Para que otras pestañas del mismo navegador vean el cambio en modo
        // `broadcast` (sin worker). No-op si la respuesta no fue 2xx.
        publicarTicketMutado(response.ok, tarjeta.id, ["updated"]);
        const payload = (await response.json().catch(() => null)) as
          | { ticket?: { prioridad?: PrioridadTicket }; error?: string }
          | null;
        if (!response.ok) throw new Error(payload?.error || "No se pudo cambiar la prioridad");
        const aplicada = payload?.ticket?.prioridad;
        if (aplicada && aplicada !== prioridad) {
          setColumnas(parchearTarjeta(columnas, tarjeta.id, { prioridad: aplicada }));
        }
        setAviso(
          `Prioridad de ${tarjeta.titulo}: ${PRIORIDAD_LABEL[aplicada ?? prioridad].toLowerCase()}.`,
        );
      } catch (err: unknown) {
        setColumnas(foto);
        avisar("error", err instanceof Error ? err.message : "No se pudo cambiar la prioridad");
      } finally {
        setPrioridadEnCurso(null);
        pedirRecarga();
      }
    },
    [columnas, avisar, pedirRecarga],
  );

  const abrirDetalle = useCallback((id: number) => setTicketAbiertoId(id), []);

  const totalVisible = columnas.reduce((suma, columna) => suma + columna.total, 0);

  return (
    <div className="space-y-4">
      {/* Relato para el lector de pantalla: lo que cuentan los `toast`, que no
          llegan a ninguna región anunciada. */}
      <p aria-live="polite" role="status" className="sr-only">
        {aviso}
      </p>

      <header className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h1 className="text-xl font-semibold text-gray-900 dark:text-gray-100">
            Tablero de Reportes
          </h1>
          <p className="text-sm text-gray-500 dark:text-gray-400">
            Vista de solo lectura. Haz clic en una tarjeta para abrir su detalle.
          </p>
        </div>
        {!cargando && !error && (
          <p className="text-xs text-gray-500 dark:text-gray-400">
            {totalVisible} {totalVisible === 1 ? "ticket" : "tickets"}
          </p>
        )}
      </header>

      <FiltrosTablero
        filtros={filtros}
        espacios={espacios}
        puedeFiltrarMios={rol === "SOPORTE_TECNICO"}
        recargando={recargando}
        onCambiar={cambiarFiltros}
        onLimpiar={() => cambiarFiltros(FILTROS_VACIOS)}
        onRecargar={() => cargar(true)}
      />

      {error && (
        <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900/40 dark:bg-red-900/25 dark:text-red-200">
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          {error}
        </div>
      )}

      {cargando ? (
        <div className="flex items-center justify-center py-16">
          <Loader2 className="h-6 w-6 animate-spin text-gray-400 dark:text-gray-500" />
        </div>
      ) : (
        // Cinco columnas no caben a lo ancho en una pantalla chica: se
        // desplazan en horizontal antes que apretarse hasta ser ilegibles.
        <div className="flex gap-3 overflow-x-auto pb-2">
          {columnas.map((columna) => (
            <ColumnaTablero
              key={columna.estado}
              estado={columna.estado}
              total={columna.total}
              mostradas={columna.tarjetas.length}
              recortada={columna.recortada}
            >
              {columna.tarjetas.map((tarjeta) => (
                <TarjetaTicket
                  key={tarjeta.id}
                  tarjeta={tarjeta}
                  onAbrir={abrirDetalle}
                  onPrioridad={cambiarPrioridad}
                  prioridadEnCurso={prioridadEnCurso === tarjeta.id}
                />
              ))}
            </ColumnaTablero>
          ))}
        </div>
      )}

      <TicketDetalleModal ticketId={ticketAbiertoId} onClose={() => setTicketAbiertoId(null)} />
    </div>
  );
}
