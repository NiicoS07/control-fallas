"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { AlertCircle, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { apiJson } from "@/lib/api/client";
import { useRealtimeSync } from "@/hooks/useRealtimeSync";
import TicketDetalleModal from "@/components/tickets/TicketDetalleModal";
import {
  COLUMNAS_MANTENCION,
  type ColumnaMantencion,
  type TarjetaMantencion,
} from "@/lib/tablero/columnas-mantenciones";
import {
  aConsultaMantenciones,
  FILTROS_MANTENCIONES_VACIOS,
  listarDescartadosMantenciones,
  normalizarFiltrosMantenciones,
  type FiltrosMantenciones as Filtros,
} from "@/lib/tablero/filtros-mantenciones";
import ColumnaMantencionBoard from "./ColumnaMantencionBoard";
import FiltrosMantencionesBar, { type OpcionFiltro } from "./FiltrosMantencionesBar";
import TarjetaMantencionCard from "./TarjetaMantencionCard";

/**
 * Tablero de mantenciones programadas (RF041 opción B): su propia vista,
 * agrupada por avance y no por `estado` crudo. De solo lectura, igual que el
 * tablero de reportes: las tarjetas cambian de columna solas cuando soporte
 * toma, deja, marca equipos o cierra/cancela desde la app móvil o el detalle.
 *
 * A diferencia del tablero de reportes (`TableroReportes`/`TarjetaTicket`),
 * esta vista no ofrece ni siquiera el cambio de prioridad: nada de lo que
 * dibuja hace un PATCH. "Solo lectura" acá es estricto — no hay ningún
 * control de escritura, por eso el barrido de `tablero-solo-lectura.test.ts`
 * no busca `/prioridad` en estos archivos como sí lo hace en los de reportes.
 */

type ColumnaApi = {
  columna: ColumnaMantencion;
  tarjetas: TarjetaMantencion[];
  total: number;
  recortada: boolean;
};
type RespuestaApi = { columnas: ColumnaApi[]; periodos: string[] };

const COLUMNAS_VACIAS: ColumnaApi[] = COLUMNAS_MANTENCION.map((columna) => ({
  columna,
  tarjetas: [],
  total: 0,
  recortada: false,
}));

export default function TableroMantenciones() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const { filtros, descartados } = useMemo(
    () => normalizarFiltrosMantenciones(new URLSearchParams(searchParams.toString())),
    [searchParams],
  );
  const consulta = useMemo(() => aConsultaMantenciones(filtros), [filtros]);

  const [columnas, setColumnas] = useState<ColumnaApi[]>(COLUMNAS_VACIAS);
  const [periodos, setPeriodos] = useState<string[]>([]);
  const [laboratorios, setLaboratorios] = useState<OpcionFiltro[]>([]);
  const [cargando, setCargando] = useState(true);
  const [recargando, setRecargando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // El detalle se abre en el mismo modal que usa el tablero de reportes
  // (tablero-modal-ticket): ya sabe mostrar una mantención programada
  // (`TicketDetalleContenido` → `MantencionProgramadaDetalle`).
  const [ticketAbiertoId, setTicketAbiertoId] = useState<number | null>(null);
  /** Lo último que pasó, para el lector de pantalla (los `toast` no le llegan). */
  const [aviso, setAviso] = useState("");

  /**
   * Número de la última petición disparada, igual que en `TableroReportes`:
   * `cargar` se llama desde el montaje/cambio de filtro y desde tiempo real,
   * que pueden solaparse y no vuelven en orden.
   */
  const peticion = useRef(0);

  const cargar = useCallback(
    async (silencioso: boolean) => {
      const sello = ++peticion.current;
      const vigente = () => sello === peticion.current;
      if (silencioso) setRecargando(true);
      else setCargando(true);
      try {
        const datos = await apiJson<RespuestaApi>(`/api/tickets/tablero?${consulta}`, {
          cache: "no-store",
        });
        if (!vigente()) return;
        setColumnas(datos.columnas);
        setPeriodos(datos.periodos);
        setError(null);
      } catch (err: unknown) {
        if (!vigente()) return;
        setError(err instanceof Error ? err.message : "No se pudo cargar el tablero");
      } finally {
        if (vigente()) {
          setCargando(false);
          setRecargando(false);
        }
      }
    },
    [consulta],
  );

  useEffect(() => {
    void cargar(false);
  }, [cargar]);

  // Un filtro imposible en la URL se ignora al leerlo; acá además se limpia la
  // URL, igual que en `TableroReportes`, con `replace` porque es una
  // corrección, no una navegación. `aConsultaMantenciones` reafirma
  // `vista=mantenciones`.
  useEffect(() => {
    if (!descartados.length) return;
    router.replace(`/tablero?${aConsultaMantenciones(filtros)}`, { scroll: false });
    const nombres = listarDescartadosMantenciones(descartados);
    const mensaje = `Se ignoró un filtro inválido en la dirección: ${nombres}.`;
    toast.warning(mensaje);
    setAviso(mensaje);
  }, [descartados, filtros, router]);

  // Los laboratorios no dependen de los filtros, así que se piden una vez
  // (igual que el filtro de sala del tablero de reportes).
  useEffect(() => {
    let vigente = true;
    apiJson<Array<{ id: number; nombre: string; numero: string | null }>>("/api/laboratorios")
      .then((laboratorios) => {
        if (!vigente) return;
        const nombrar = (lab: { nombre: string; numero: string | null }) =>
          [lab.nombre, lab.numero].filter(Boolean).join(" ");
        setLaboratorios(laboratorios.map((lab) => ({ valor: String(lab.id), etiqueta: nombrar(lab) })));
      })
      .catch(() => {
        // Sin la lista el filtro de laboratorio queda vacío, que es mejor que
        // tumbar el tablero entero por esto.
      });
    return () => {
      vigente = false;
    };
  }, []);

  useRealtimeSync("tickets-updated", () => void cargar(true));

  const cambiarFiltros = useCallback(
    (cambio: Partial<Filtros>) => {
      router.push(`/tablero?${aConsultaMantenciones({ ...filtros, ...cambio })}`, { scroll: false });
    },
    [filtros, router],
  );

  const abrirDetalle = useCallback((id: number) => setTicketAbiertoId(id), []);

  /**
   * El soporte asignado no tiene un catálogo propio accesible para
   * SOPORTE_TECNICO (`GET /api/usuarios` es solo ADMIN, y esta vista no debía
   * tocar permisos), así que las opciones del filtro salen de los soportes
   * que ya aparecen asignados en el tablero cargado — igual que
   * `MantencionesProgramadas` arma su lista de laboratorios a partir de las
   * filas que ya tiene, sin pedir un catálogo aparte.
   */
  // Nombres de soporte vistos en cualquier carga anterior, para que el
  // elegido en el filtro no desaparezca del `<select>` si, al combinarlo con
  // otro filtro (período o laboratorio), el tablero recién cargado ya no lo
  // trae: sin esto el control queda sin ninguna opción marcada.
  const etiquetasSoporteConocidas = useRef<Map<string, string>>(new Map());

  const soportes = useMemo<OpcionFiltro[]>(() => {
    const nombres = new Map<string, string>();
    for (const columna of columnas) {
      for (const tarjeta of columna.tarjetas) {
        for (const asignado of tarjeta.asignados) {
          nombres.set(asignado.usuarioId, asignado.nombre);
          etiquetasSoporteConocidas.current.set(asignado.usuarioId, asignado.nombre);
        }
      }
    }
    if (filtros.soporte && !nombres.has(filtros.soporte)) {
      nombres.set(filtros.soporte, etiquetasSoporteConocidas.current.get(filtros.soporte) ?? "Soporte seleccionado");
    }
    return [...nombres.entries()]
      .map(([valor, etiqueta]) => ({ valor, etiqueta }))
      .sort((a, b) => a.etiqueta.localeCompare(b.etiqueta, "es"));
  }, [columnas, filtros.soporte]);

  const periodosOpciones = useMemo<OpcionFiltro[]>(
    () => periodos.map((p) => ({ valor: p, etiqueta: p })),
    [periodos],
  );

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
            Mantenciones programadas
          </h1>
          <p className="text-sm text-gray-500 dark:text-gray-400">
            Vista de solo lectura, agrupada por avance. Haz clic en una tarjeta para abrir su detalle.
          </p>
        </div>
        {!cargando && !error && (
          <p className="text-xs text-gray-500 dark:text-gray-400">
            {totalVisible} {totalVisible === 1 ? "mantención" : "mantenciones"}
          </p>
        )}
      </header>

      <FiltrosMantencionesBar
        filtros={filtros}
        periodos={periodosOpciones}
        laboratorios={laboratorios}
        soportes={soportes}
        recargando={recargando}
        onCambiar={cambiarFiltros}
        onLimpiar={() => cambiarFiltros(FILTROS_MANTENCIONES_VACIOS)}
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
        <div className="flex gap-3 overflow-x-auto pb-2">
          {columnas.map((columna) => (
            <ColumnaMantencionBoard
              key={columna.columna}
              columna={columna.columna}
              total={columna.total}
              mostradas={columna.tarjetas.length}
              recortada={columna.recortada}
            >
              {columna.tarjetas.map((tarjeta) => (
                <TarjetaMantencionCard key={tarjeta.id} tarjeta={tarjeta} onAbrir={abrirDetalle} />
              ))}
            </ColumnaMantencionBoard>
          ))}
        </div>
      )}

      <TicketDetalleModal ticketId={ticketAbiertoId} onClose={() => setTicketAbiertoId(null)} />
    </div>
  );
}
