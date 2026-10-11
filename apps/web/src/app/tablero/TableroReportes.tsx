"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useSession } from "next-auth/react";
import {
  DndContext,
  DragOverlay,
  MouseSensor,
  TouchSensor,
  pointerWithin,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { restrictToWindowEdges } from "@dnd-kit/modifiers";
import { AlertCircle, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { apiFetch, apiJson } from "@/lib/api/client";
import { useRealtimeSync } from "@/hooks/useRealtimeSync";
import { PrioridadBadge, TipoReporteBadge, type PrioridadTicket } from "@/components/ui/ClasificacionTicket";
import {
  columnasDestino,
  ESTADO_LABEL,
  ESTADOS_TABLERO,
  ESTADOS_TERMINALES,
  evaluarTransicion,
  ordenarColumna,
  type ComandoTransicion,
  type EstadoTablero,
  type RolTablero,
  type TarjetaTablero,
} from "@/lib/tablero/transiciones";
import ColumnaTablero from "./ColumnaTablero";
import FiltrosTablero, { FILTROS_VACIOS, type FiltrosTablero as Filtros, type OpcionEspacio } from "./FiltrosTablero";
import ModalTransicion from "./ModalTransicion";
import TarjetaTicket from "./TarjetaTicket";

/**
 * Tablero de reportes tipo Trello (RF041).
 *
 * Una columna por estado, con las tarjetas ordenadas por prioridad y después
 * por antigüedad. Arrastrar una tarjeta ejecuta el comando de `api/tickets/[id]/*`
 * que corresponde a ese par de columnas; qué par corresponde a qué comando (y
 * con qué precondiciones) lo decide `lib/tablero/transiciones`, que es lógica
 * pura y está cubierta por tests.
 *
 * Tres cosas que vale la pena tener presentes al leer esto:
 *
 * - **El cambio es optimista pero reversible.** La tarjeta se mueve de columna
 *   antes de que conteste la API; si contesta con error, o si contesta bien
 *   pero el ticket no quedó en el estado que se pidió, se vuelve a la foto
 *   anterior y se avisa.
 * - **Un refetch no interrumpe un arrastre.** Mientras se arrastra, hay un
 *   comando en vuelo o está abierto el modal, las recargas en vivo se anotan y
 *   se aplican recién al terminar: si no, el tablero se redibujaría debajo del
 *   cursor y el arrastre se perdería.
 * - **Esconder una acción no es autorizarla.** La autorización real es la de
 *   cada ruta; acá se replica para no ofrecer un arrastre destinado a fallar.
 */

type ColumnaApi = {
  estado: EstadoTablero;
  tarjetas: TarjetaTablero[];
  total: number;
  recortada: boolean;
};

type Pendiente = {
  tarjeta: TarjetaTablero;
  hacia: EstadoTablero;
  comando: ComandoTransicion;
};

const COLUMNAS_VACIAS: ColumnaApi[] = ESTADOS_TABLERO.map((estado) => ({
  estado,
  tarjetas: [],
  total: 0,
  recortada: false,
}));

function leerFiltros(params: URLSearchParams): Filtros {
  return {
    tipo: params.get("tipo") ?? "",
    prioridad: params.get("prioridad") ?? "",
    espacio: params.get("espacio") ?? "",
    desde: params.get("desde") ?? "",
    hasta: params.get("hasta") ?? "",
    soloMios: params.get("soloMios") === "1",
  };
}

function aConsulta(filtros: Filtros): string {
  const params = new URLSearchParams();
  if (filtros.tipo) params.set("tipo", filtros.tipo);
  if (filtros.prioridad) params.set("prioridad", filtros.prioridad);
  if (filtros.espacio) params.set("espacio", filtros.espacio);
  if (filtros.desde) params.set("desde", filtros.desde);
  if (filtros.hasta) params.set("hasta", filtros.hasta);
  if (filtros.soloMios) params.set("soloMios", "1");
  return params.toString();
}

/** Mueve una tarjeta de columna sin esperar a la API. */
function aplicarMovimiento(
  columnas: ColumnaApi[],
  tarjeta: TarjetaTablero,
  hacia: EstadoTablero,
): ColumnaApi[] {
  const movida: TarjetaTablero = {
    ...tarjeta,
    estado: hacia,
    // Las columnas terminales se ordenan por fecha de cierre, así que la
    // tarjeta recién movida necesita una para caer donde va a quedar. Es la
    // misma que va a escribir el comando.
    fechaCierre: ESTADOS_TERMINALES.includes(hacia) ? new Date().toISOString() : null,
  };
  return columnas.map((columna) => {
    if (columna.estado === tarjeta.estado) {
      return {
        ...columna,
        tarjetas: columna.tarjetas.filter((t) => t.id !== tarjeta.id),
        total: Math.max(0, columna.total - 1),
      };
    }
    if (columna.estado === hacia) {
      return {
        ...columna,
        tarjetas: ordenarColumna(hacia, [...columna.tarjetas, movida]),
        total: columna.total + 1,
      };
    }
    return columna;
  });
}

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
  const usuarioId = usuario?.id ?? "";
  const rol: RolTablero | null =
    usuario?.rol === "ADMIN" || usuario?.rol === "SOPORTE_TECNICO" ? usuario.rol : null;

  const filtros = useMemo(() => leerFiltros(new URLSearchParams(searchParams.toString())), [searchParams]);
  const consulta = useMemo(() => aConsulta(filtros), [filtros]);

  const [columnas, setColumnas] = useState<ColumnaApi[]>(COLUMNAS_VACIAS);
  const [espacios, setEspacios] = useState<OpcionEspacio[]>([]);
  const [cargando, setCargando] = useState(true);
  const [recargando, setRecargando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [arrastrada, setArrastrada] = useState<TarjetaTablero | null>(null);
  const [pendiente, setPendiente] = useState<Pendiente | null>(null);
  const [enCurso, setEnCurso] = useState<number | null>(null);

  // Mientras se arrastra, se ejecuta un comando o está abierto el modal, el
  // tablero no se puede redibujar debajo del usuario.
  const ocupado = arrastrada !== null || pendiente !== null || enCurso !== null;
  const ocupadoRef = useRef(ocupado);
  ocupadoRef.current = ocupado;
  const recargaDiferida = useRef(false);

  const cargar = useCallback(
    async (silencioso: boolean) => {
      if (silencioso) setRecargando(true);
      else setCargando(true);
      try {
        const datos = await apiJson<{ columnas: ColumnaApi[] }>(
          `/api/tickets/tablero${consulta ? `?${consulta}` : ""}`,
          { cache: "no-store" },
        );
        setColumnas(datos.columnas);
        setError(null);
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : "No se pudo cargar el tablero");
      } finally {
        setCargando(false);
        setRecargando(false);
      }
    },
    [consulta],
  );

  useEffect(() => {
    cargar(false);
  }, [cargar]);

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
    if (ocupadoRef.current) {
      recargaDiferida.current = true;
      return;
    }
    cargar(true);
  });

  useEffect(() => {
    if (!ocupado && recargaDiferida.current) {
      recargaDiferida.current = false;
      cargar(true);
    }
  }, [ocupado, cargar]);

  const cambiarFiltros = useCallback(
    (cambio: Partial<Filtros>) => {
      const siguiente = aConsulta({ ...filtros, ...cambio });
      router.replace(siguiente ? `/tablero?${siguiente}` : "/tablero", { scroll: false });
    },
    [filtros, router],
  );

  const mouseSensor = useSensor(MouseSensor, { activationConstraint: { distance: 6 } });
  const touchSensor = useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 6 } });
  const sensors = useSensors(mouseSensor, touchSensor);

  /** Las columnas que aceptarían la tarjeta que se está arrastrando. */
  const destinos = useMemo(() => {
    if (!arrastrada || !rol) return [] as EstadoTablero[];
    return columnasDestino({ ticket: arrastrada, rol, usuarioId });
  }, [arrastrada, rol, usuarioId]);

  const cuerpoDelComando = useCallback(
    async (comando: ComandoTransicion, texto: string, tarjeta: TarjetaTablero) => {
      const cuerpo: Record<string, unknown> = {};
      if (comando.pide === "motivoCancelacion" || comando.pide === "motivoReapertura") {
        cuerpo.motivo = texto;
      }
      if (comando.pide === "comentarioCierre" && texto) cuerpo.comentario = texto;
      if (comando.requiereItems) {
        // `reabrir` necesita qué equipos reabrir y el tablero no los trae. Se
        // leen del detalle justo acá para no mandar una lista vieja: el tablero
        // reabre el ticket completo, y el modal lo dice.
        const detalle = await apiJson<{ itemsEquipo?: Array<{ id: number }> }>(
          `/api/tickets/${tarjeta.id}`,
        );
        const items = (detalle.itemsEquipo ?? []).map((item) => item.id);
        if (!items.length) throw new Error("El ticket no tiene equipos que reabrir");
        cuerpo.equiposSeleccionados = items;
      }
      return cuerpo;
    },
    [],
  );

  const ejecutar = useCallback(
    async (tarjeta: TarjetaTablero, hacia: EstadoTablero, comando: ComandoTransicion, texto: string) => {
      const foto = columnas;
      setColumnas(aplicarMovimiento(columnas, tarjeta, hacia));
      setEnCurso(tarjeta.id);
      try {
        const cuerpo = await cuerpoDelComando(comando, texto, tarjeta);
        const response = await apiFetch(`/api/tickets/${tarjeta.id}/${comando.comando}`, {
          method: comando.metodo,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(cuerpo),
        });
        const payload = (await response.json().catch(() => null)) as
          | { ticket?: { estado?: EstadoTablero }; error?: string }
          | null;
        if (!response.ok) {
          throw new Error(payload?.error || `No se pudo ${comando.etiqueta.toLowerCase()}`);
        }
        const aplicado = payload?.ticket?.estado;
        // Un comando puede responder 200 sin haber movido el ticket (por
        // ejemplo `asignar` sobre un ticket que ya estaba asignado a quien lo
        // pide). Eso no es un éxito para el tablero: la tarjeta volvería a su
        // columna en la próxima recarga y nadie habría dicho por qué.
        // El modal se cierra en los dos casos: reintentar no cambiaría nada.
        setPendiente(null);
        if (aplicado && aplicado !== hacia) {
          setColumnas(foto);
          toast.warning(
            `El ticket #${tarjeta.id} sigue en ${ESTADO_LABEL[aplicado]}: el comando no cambió su estado.`,
          );
          return;
        }
        toast.success(`Ticket #${tarjeta.id} en ${ESTADO_LABEL[hacia]}.`);
      } catch (err: unknown) {
        // El modal queda abierto a propósito si falló: puede ser algo que el
        // usuario corrige y reintenta sin volver a arrastrar.
        setColumnas(foto);
        toast.error(err instanceof Error ? err.message : `No se pudo ${comando.etiqueta.toLowerCase()}`);
      } finally {
        setEnCurso(null);
        // La respuesta trae el ticket, pero no los totales ni el orden del
        // resto de las columnas: la foto buena la tiene el servidor.
        cargar(true);
      }
    },
    [columnas, cuerpoDelComando, cargar],
  );

  const onDragStart = useCallback((evento: DragStartEvent) => {
    const tarjeta = (evento.active.data.current as { tarjeta?: TarjetaTablero } | undefined)?.tarjeta;
    setArrastrada(tarjeta ?? null);
  }, []);

  const onDragEnd = useCallback(
    (evento: DragEndEvent) => {
      const tarjeta = (evento.active.data.current as { tarjeta?: TarjetaTablero } | undefined)?.tarjeta;
      setArrastrada(null);
      const destino = evento.over?.id;
      if (!tarjeta || !rol || typeof destino !== "string") return;
      const hacia = destino as EstadoTablero;
      // Soltar en la misma columna no es un movimiento: el orden lo fija la
      // prioridad, así que no hay nada que avisar.
      if (hacia === tarjeta.estado) return;

      const transicion = evaluarTransicion({
        desde: tarjeta.estado,
        hacia,
        ticket: tarjeta,
        rol,
        usuarioId,
      });
      if (!transicion.permitida) {
        // Un movimiento que no corresponde no es un error del sistema: se
        // explica por dónde sí se hace y la tarjeta se queda donde estaba.
        toast.warning(transicion.motivo);
        return;
      }
      if (transicion.comando.pide) {
        setPendiente({ tarjeta, hacia, comando: transicion.comando });
        return;
      }
      void ejecutar(tarjeta, hacia, transicion.comando, "");
    },
    [ejecutar, rol, usuarioId],
  );

  const cambiarPrioridad = useCallback(
    async (tarjeta: TarjetaTablero, prioridad: PrioridadTicket) => {
      if (prioridad === tarjeta.prioridad) return;
      const foto = columnas;
      setColumnas(parchearTarjeta(columnas, tarjeta.id, { prioridad }));
      setEnCurso(tarjeta.id);
      try {
        const response = await apiFetch(`/api/tickets/${tarjeta.id}/prioridad`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ prioridad }),
        });
        const payload = (await response.json().catch(() => null)) as
          | { ticket?: { prioridad?: PrioridadTicket }; error?: string }
          | null;
        if (!response.ok) throw new Error(payload?.error || "No se pudo cambiar la prioridad");
        const aplicada = payload?.ticket?.prioridad;
        if (aplicada && aplicada !== prioridad) {
          setColumnas(parchearTarjeta(columnas, tarjeta.id, { prioridad: aplicada }));
        }
      } catch (err: unknown) {
        setColumnas(foto);
        toast.error(err instanceof Error ? err.message : "No se pudo cambiar la prioridad");
      } finally {
        setEnCurso(null);
      }
    },
    [columnas],
  );

  const abrirDetalle = useCallback((id: number) => router.push(`/tickets/${id}`), [router]);

  const totalVisible = columnas.reduce((suma, columna) => suma + columna.total, 0);

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h1 className="text-xl font-semibold text-gray-900 dark:text-gray-100">
            Tablero de Reportes
          </h1>
          <p className="text-sm text-gray-500 dark:text-gray-400">
            Arrastra una tarjeta para mover el ticket. Haz clic para abrir su detalle.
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
        <DndContext
          sensors={sensors}
          collisionDetection={pointerWithin}
          modifiers={[restrictToWindowEdges]}
          onDragStart={onDragStart}
          onDragEnd={onDragEnd}
          onDragCancel={() => setArrastrada(null)}
        >
          {/* Cinco columnas no caben a lo ancho en una pantalla chica: se
              desplazan en horizontal antes que apretarse hasta ser ilegibles. */}
          <div className="flex gap-3 overflow-x-auto pb-2">
            {columnas.map((columna) => (
              <ColumnaTablero
                key={columna.estado}
                estado={columna.estado}
                total={columna.total}
                mostradas={columna.tarjetas.length}
                recortada={columna.recortada}
                hayArrastre={arrastrada !== null}
                aceptaArrastre={destinos.includes(columna.estado)}
              >
                {columna.tarjetas.map((tarjeta) => (
                  <TarjetaTicket
                    key={tarjeta.id}
                    tarjeta={tarjeta}
                    arrastrable={
                      !!rol &&
                      enCurso === null &&
                      columnasDestino({ ticket: tarjeta, rol, usuarioId }).length > 0
                    }
                    onAbrir={abrirDetalle}
                    onPrioridad={cambiarPrioridad}
                    prioridadEnCurso={enCurso === tarjeta.id}
                  />
                ))}
              </ColumnaTablero>
            ))}
          </div>

          <DragOverlay dropAnimation={null}>
            {arrastrada && (
              <div className="w-60 rounded-xl border border-[var(--brand-accent)]/40 bg-white p-3 dark:bg-zinc-800">
                <p className="truncate text-sm font-medium text-gray-900 dark:text-gray-100">
                  {arrastrada.titulo}
                </p>
                <p className="truncate text-xs text-gray-500 dark:text-gray-400">
                  {arrastrada.ubicacion}
                </p>
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <TipoReporteBadge tipo={arrastrada.tipo} />
                  <PrioridadBadge prioridad={arrastrada.prioridad} />
                </div>
              </div>
            )}
          </DragOverlay>
        </DndContext>
      )}

      {pendiente && (
        <ModalTransicion
          dato={pendiente.comando.pide!}
          tarjeta={pendiente.tarjeta}
          enCurso={enCurso === pendiente.tarjeta.id}
          onConfirmar={(texto) =>
            void ejecutar(pendiente.tarjeta, pendiente.hacia, pendiente.comando, texto)
          }
          onCancelar={() => setPendiente(null)}
        />
      )}
    </div>
  );
}
