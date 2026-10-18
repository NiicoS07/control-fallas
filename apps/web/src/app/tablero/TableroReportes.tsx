"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useSession } from "next-auth/react";
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  closestCenter,
  pointerWithin,
  useSensor,
  useSensors,
  type Announcements,
  type CollisionDetection,
  type DragEndEvent,
  type DragStartEvent,
  type KeyboardCoordinateGetter,
  type ScreenReaderInstructions,
} from "@dnd-kit/core";
import { restrictToWindowEdges } from "@dnd-kit/modifiers";
import { AlertCircle, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { apiFetch, apiJson } from "@/lib/api/client";
import { useRealtimeSync } from "@/hooks/useRealtimeSync";
import { publicarTicketMutado } from "@/lib/realtime/ticket-events";
import {
  PRIORIDAD_LABEL,
  PrioridadBadge,
  TipoReporteBadge,
  type PrioridadTicket,
} from "@/components/ui/ClasificacionTicket";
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
import { desplazamientoVecina, type RectColumna } from "@/lib/tablero/teclado";
import {
  aConsulta,
  FILTROS_VACIOS,
  listarDescartados,
  normalizarFiltros,
  type FiltrosTablero as Filtros,
} from "@/lib/tablero/filtros";
import ColumnaTablero from "./ColumnaTablero";
import FiltrosTablero, { type OpcionEspacio } from "./FiltrosTablero";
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

/**
 * Adaptador entre el `KeyboardSensor` y `desplazamientoVecina`: junta los
 * rectángulos de las columnas y traduce el desplazamiento a coordenadas.
 *
 * Arriba y abajo no hacen nada a propósito: dentro de una columna el orden lo
 * fija la prioridad y no se reordena a mano (está fuera del alcance de RF041).
 */
const coordenadasTeclado: KeyboardCoordinateGetter = (evento, { currentCoordinates, context }) => {
  const paso = evento.code === "ArrowRight" ? 1 : evento.code === "ArrowLeft" ? -1 : 0;
  if (!paso) return undefined;

  const columnas = ESTADOS_TABLERO.map((estado, indice) => {
    const rect = context.droppableContainers.get(estado)?.rect.current;
    return rect ? { indice, left: rect.left, width: rect.width } : null;
  }).filter((columna): columna is RectColumna => columna !== null);

  const desplazamiento = desplazamientoVecina({
    xTarjeta: currentCoordinates.x,
    anchoTarjeta: context.active?.rect.current.initial?.width ?? 0,
    columnas,
    paso,
  });
  if (desplazamiento === null) return undefined;
  return { ...currentCoordinates, x: currentCoordinates.x + desplazamiento };
};

/**
 * `pointerWithin` es lo más preciso con el mouse, pero necesita un puntero: con
 * el teclado no hay ninguno y devolvería siempre vacío, así que ahí se cae a
 * `closestCenter`, que trabaja sobre el rectángulo desplazado.
 */
const detectarColision: CollisionDetection = (args) => {
  const porPuntero = pointerWithin(args);
  return porPuntero.length > 0 ? porPuntero : closestCenter(args);
};

const INSTRUCCIONES_LECTOR: ScreenReaderInstructions = {
  draggable:
    "Para levantar la tarjeta, pulsa la barra espaciadora. Con las flechas izquierda y derecha la mueves de columna, con espacio la sueltas y con Escape cancelas. Pulsa Enter para abrir el detalle del ticket.",
};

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
  const [arrastrada, setArrastrada] = useState<TarjetaTablero | null>(null);
  const [pendiente, setPendiente] = useState<Pendiente | null>(null);
  // Dos cosas distintas, dos estados: el ticket cuya transición está en vuelo y
  // el ticket cuya prioridad está en vuelo. Con un solo campo, cerrar un ticket
  // deshabilitaba su `<select>` de prioridad como si se estuviera repriorizando,
  // y volvía no arrastrables todas las demás tarjetas.
  const [comandoEnCurso, setComandoEnCurso] = useState<number | null>(null);
  const [prioridadEnCurso, setPrioridadEnCurso] = useState<number | null>(null);
  /** Lo último que pasó, para el lector de pantalla (los `toast` no le llegan). */
  const [aviso, setAviso] = useState("");

  // Mientras se arrastra, se ejecuta un comando o está abierto el modal, el
  // tablero no se puede redibujar debajo del usuario.
  const ocupado =
    arrastrada !== null || pendiente !== null || comandoEnCurso !== null || prioridadEnCurso !== null;
  const ocupadoRef = useRef(ocupado);
  ocupadoRef.current = ocupado;
  const recargaDiferida = useRef(false);
  /**
   * Número de la última petición disparada. `cargar` se llama desde tres lados
   * —montaje y cambio de filtro, tiempo real, y el final de un comando— que
   * pueden solaparse, y las respuestas no vuelven en orden. Sin este sello, un
   * GET viejo que llega tarde pinta sus columnas encima de las del filtro
   * nuevo: el tablero termina mostrando datos que no corresponden a lo que
   * dicen los controles ni la URL, y nada avisa.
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
   * terminar un comando el tablero todavía está ocupado, así que esta queda
   * anotada y la dispara una sola vez el efecto de más abajo.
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

  const mouseSensor = useSensor(MouseSensor, { activationConstraint: { distance: 6 } });
  const touchSensor = useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 6 } });
  // Solo espacio levanta y suelta: Enter se deja libre para abrir el detalle,
  // que es lo que la tarjeta hace con Enter desde el principio.
  const keyboardSensor = useSensor(KeyboardSensor, {
    keyboardCodes: { start: ["Space"], cancel: ["Escape"], end: ["Space"] },
    coordinateGetter: coordenadasTeclado,
  });
  const sensors = useSensors(mouseSensor, touchSensor, keyboardSensor);

  /** Las columnas que aceptarían la tarjeta que se está arrastrando. */
  const destinos = useMemo(() => {
    if (!arrastrada || !rol) return [] as EstadoTablero[];
    return columnasDestino({ ticket: arrastrada, rol, usuarioId });
  }, [arrastrada, rol, usuarioId]);

  /**
   * Lo que el comando necesita en el cuerpo. Todos los que el tablero ejecuta
   * se conforman con un texto o con nada: los que piden elegir equipos uno por
   * uno (reabrir) no se arrastran, viven en el detalle del ticket.
   */
  const cuerpoDelComando = useCallback((comando: ComandoTransicion, texto: string) => {
    const cuerpo: Record<string, unknown> = {};
    if (comando.pide === "motivoCancelacion") cuerpo.motivo = texto;
    if (comando.pide === "comentarioCierre" && texto) cuerpo.comentario = texto;
    return cuerpo;
  }, []);

  /**
   * Avisa por los dos canales a la vez: el `toast`, que se ve, y la región
   * `aria-live`, que se oye. Los `toast` de sonner no llegan al lector de
   * pantalla, así que sin esto el resultado real de un arrastre —se movió, la
   * API lo rechazó— era justo lo único que no se anunciaba.
   */
  const avisar = useCallback((tono: "exito" | "atencion" | "error", mensaje: string) => {
    if (tono === "exito") toast.success(mensaje);
    else if (tono === "atencion") toast.warning(mensaje);
    else toast.error(mensaje);
    setAviso(mensaje);
  }, []);

  const ejecutar = useCallback(
    async (tarjeta: TarjetaTablero, hacia: EstadoTablero, comando: ComandoTransicion, texto: string) => {
      const foto = columnas;
      setColumnas(aplicarMovimiento(columnas, tarjeta, hacia));
      setComandoEnCurso(tarjeta.id);
      try {
        const cuerpo = cuerpoDelComando(comando, texto);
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
          avisar(
            "atencion",
            `El ticket #${tarjeta.id} sigue en ${ESTADO_LABEL[aplicado]}: el comando no cambió su estado.`,
          );
          return;
        }
        // Para que otras pestañas del mismo navegador (tablero, listado,
        // detalle) vean el cambio en modo `broadcast` (sin worker). Solo en
        // el camino de cambio real: la misma guarda que arriba trata el "200
        // que no movió nada" como no-éxito, así que tampoco hay nada que
        // publicar. `updated` como changeKind genérico: el detalle del
        // ticket, si está abierto en otra pestaña, pide siempre el completo
        // ante un cambio que no sea exactamente "commented".
        publicarTicketMutado(true, tarjeta.id, ["updated"]);
        avisar("exito", `${tarjeta.titulo} quedó en ${ESTADO_LABEL[hacia]}.`);
      } catch (err: unknown) {
        // El modal queda abierto a propósito si falló: puede ser algo que el
        // usuario corrige y reintenta sin volver a arrastrar.
        setColumnas(foto);
        avisar(
          "error",
          err instanceof Error ? err.message : `No se pudo ${comando.etiqueta.toLowerCase()}`,
        );
      } finally {
        setComandoEnCurso(null);
        // La respuesta trae el ticket, pero no los totales ni el orden del
        // resto de las columnas: la foto buena la tiene el servidor. Pasa por
        // `pedirRecarga` para no salir junto con la recarga diferida.
        pedirRecarga();
      }
    },
    [columnas, cuerpoDelComando, pedirRecarga, avisar],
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
        avisar("atencion", transicion.motivo);
        return;
      }
      if (transicion.comando.pide) {
        setPendiente({ tarjeta, hacia, comando: transicion.comando });
        return;
      }
      void ejecutar(tarjeta, hacia, transicion.comando, "");
    },
    [ejecutar, rol, usuarioId, avisar],
  );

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
      }
    },
    [columnas, avisar],
  );

  const abrirDetalle = useCallback((id: number) => router.push(`/tickets/${id}`), [router]);

  /**
   * Los anuncios del arrastre, en español y con el nombre del estado en vez de
   * su clave. El de soltar no dice "soltado" y nada más: pasa por el mismo
   * `evaluarTransicion` que el manejador, así que anuncia lo que de verdad va a
   * pasar —que no corresponde y por qué, que se abre el modal, o que el comando
   * salió— y nunca da por hecho un movimiento que todavía no ocurrió. El
   * resultado de la API llega después por la región `aria-live` de `avisar`.
   */
  const announcements = useMemo<Announcements>(() => {
    const tarjetaDe = (active: { data: { current?: unknown } } | null) =>
      (active?.data.current as { tarjeta?: TarjetaTablero } | undefined)?.tarjeta;

    return {
      onDragStart: ({ active }) => {
        const tarjeta = tarjetaDe(active);
        if (!tarjeta) return undefined;
        return `Levantaste ${tarjeta.titulo}, en ${ESTADO_LABEL[tarjeta.estado]}. Usa las flechas izquierda y derecha para cambiarlo de columna.`;
      },
      onDragOver: ({ active, over }) => {
        const tarjeta = tarjetaDe(active);
        if (!tarjeta || !over) return undefined;
        const hacia = over.id as EstadoTablero;
        if (hacia === tarjeta.estado) return `${tarjeta.titulo}, sobre su columna, ${ESTADO_LABEL[hacia]}.`;
        if (!rol) return undefined;
        const transicion = evaluarTransicion({ desde: tarjeta.estado, hacia, ticket: tarjeta, rol, usuarioId });
        return transicion.permitida
          ? `Sobre ${ESTADO_LABEL[hacia]}. Pulsa espacio para ${transicion.comando.etiqueta.toLowerCase()}.`
          : `Sobre ${ESTADO_LABEL[hacia]}, que no acepta esta tarjeta. ${transicion.motivo}`;
      },
      onDragEnd: ({ active, over }) => {
        const tarjeta = tarjetaDe(active);
        if (!tarjeta) return undefined;
        if (!over) return `Soltaste ${tarjeta.titulo} fuera de una columna: queda donde estaba.`;
        const hacia = over.id as EstadoTablero;
        if (hacia === tarjeta.estado) return `${tarjeta.titulo} queda en ${ESTADO_LABEL[hacia]}.`;
        if (!rol) return undefined;
        const transicion = evaluarTransicion({ desde: tarjeta.estado, hacia, ticket: tarjeta, rol, usuarioId });
        if (!transicion.permitida) return `No se movió. ${transicion.motivo}`;
        return transicion.comando.pide
          ? `${transicion.comando.etiqueta}: se abrió una ventana para confirmar.`
          : `Ejecutando: ${transicion.comando.etiqueta.toLowerCase()} de ${tarjeta.titulo}.`;
      },
      onDragCancel: ({ active }) => {
        const tarjeta = tarjetaDe(active);
        return tarjeta
          ? `Cancelaste el movimiento. ${tarjeta.titulo} queda en ${ESTADO_LABEL[tarjeta.estado]}.`
          : undefined;
      },
    };
  }, [rol, usuarioId]);

  const totalVisible = columnas.reduce((suma, columna) => suma + columna.total, 0);

  return (
    <div className="space-y-4">
      {/* Relato para el lector de pantalla: lo que cuentan los `toast`, que no
          llegan a ninguna región anunciada. */}
      <p aria-live="polite" role="status" className="sr-only">
        {aviso}
      </p>

      {/* Con el modal abierto el fondo queda fuera de alcance: no se puede
          clicar ni leer. React 18 no pasa `inert`, así que se consigue con
          `aria-hidden` y sin eventos de puntero, más la trampa de foco del
          propio modal. */}
      <div
        className={`space-y-4 ${pendiente ? "pointer-events-none" : ""}`}
        aria-hidden={pendiente ? true : undefined}
      >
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
          collisionDetection={detectarColision}
          modifiers={[restrictToWindowEdges]}
          accessibility={{ announcements, screenReaderInstructions: INSTRUCCIONES_LECTOR }}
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
                      tarjeta.puedeAbrir &&
                      !!rol &&
                      // Solo se bloquea la tarjeta que está en juego, no todas.
                      comandoEnCurso !== tarjeta.id &&
                      columnasDestino({ ticket: tarjeta, rol, usuarioId }).length > 0
                    }
                    onAbrir={abrirDetalle}
                    onPrioridad={cambiarPrioridad}
                    prioridadEnCurso={prioridadEnCurso === tarjeta.id}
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
      </div>

      {pendiente && (
        <ModalTransicion
          dato={pendiente.comando.pide!}
          tarjeta={pendiente.tarjeta}
          enCurso={comandoEnCurso === pendiente.tarjeta.id}
          onConfirmar={(texto) =>
            void ejecutar(pendiente.tarjeta, pendiente.hacia, pendiente.comando, texto)
          }
          onCancelar={() => setPendiente(null)}
        />
      )}
    </div>
  );
}
