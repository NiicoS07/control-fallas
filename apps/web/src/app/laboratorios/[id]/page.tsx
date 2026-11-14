"use client";
import { useEtiquetaBreadcrumb } from "@/app/components/BreadcrumbsContext";
import { colorEstado, etiquetaAccionEquipo, etiquetaEstado } from "@/lib/estados/presentacion";
import { partitionTickets } from "@/lib/estados/presentacion";
import { newUuid } from "@/lib/uuid";
import { apiFetch } from "@/lib/api/client";

import { useEffect, useReducer, useRef, useState } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { createPortal } from "react-dom";
import Link from "next/link";
import {
  Monitor,
  User,
  Projector,
  AlertTriangle,
  Settings,
  ArrowLeft,
  Clock,
  FileText,
  CheckCircle,
  XCircle,
  AlertCircle,
  QrCode,
  X,
  History,
  FileDown,
} from "lucide-react";
import { TipoIcon } from "@/components/ui/TipoIcon";
import QRCode from "react-qr-code";
import PlanoSkeleton from "@/components/laboratorios/PlanoSkeleton";
import { useSession } from "next-auth/react";
import { useRealtimeSync } from "@/hooks/useRealtimeSync";
import TicketDetalleModal from "@/components/tickets/TicketDetalleModal";
import TomadoPor from "@/components/tickets/TomadoPor";
import { formatearFechaHoraOGuion } from "@/lib/fechas";
import { consumirMarcasEntrada, duracionMarcaActiva, duracionMarcaReducida, parsearLayoutMiniPlano, transicionarMarcaLlegada, type EstadoMarcaLlegada } from "@/lib/miniplano";
import { esClicNormal } from "@/lib/esClicNormal";
import { hrefDetalleEquipo } from "@/lib/equipo-enlace";

type SlotType = "ESTUDIANTE" | "DOCENTE" | "PROYECTOR" | "PASILLO" | "BLOQUEADO" | "VACIO";
type EstadoOperativo = "ACTIVO" | "INACTIVO" | "DADO_BAJA";
type EstadoTecnico = "OK" | "FALLA_REPORTADA" | "EN_REPARACION" | "REPARADO";

interface Equipo {
  id: number;
  codigoQR?: string;
  tipo: { nombre: string; icono: string };
  marca?: { nombre: string };
  modelo?: { nombre: string };
  rol?: "ESTUDIANTE" | "DOCENTE";
  estadoOperativo: EstadoOperativo;
  estadoTecnico: EstadoTecnico;
}

interface Slot {
  id: string;
  x: number;
  y: number;
  type: SlotType;
  label?: string;
  equipoId?: number;
  equipo?: Equipo;
}

interface Laboratorio {
  id: number;
  nombre: string;
  numero?: string;
  pisoId: number | null;
  layoutJson?: Slot[][];
  piso?: {
    id: number;
    nombre: string;
  };
}

// Componente para mostrar el historial de un equipo
function EquipoHistorial({ equipoId }: { equipoId: number }) {
  const [historial, setHistorial] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [showHistorial, setShowHistorial] = useState(false);

  useEffect(() => {
    async function fetchHistorial() {
      try {
        const res = await apiFetch(`/api/equipos/${equipoId}/historial`);
        if (res.ok) {
          const data = await res.json();
          setHistorial(data);
        }
      } catch (e) {
        console.error("Error al cargar historial:", e);
      } finally {
        setLoading(false);
      }
    }

    if (showHistorial) {
      fetchHistorial();
    }
  }, [equipoId, showHistorial]);

  if (!showHistorial) {
    return (
      <button
        onClick={() => setShowHistorial(true)}
        className="mt-3 inline-flex items-center gap-2 text-xs text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-200 transition"
      >
        <History className="w-3 h-3" />
        Ver historial del equipo
      </button>
    );
  }

  if (loading) {
    return (
      <div className="mt-3 text-xs text-gray-500 dark:text-gray-400">
        Cargando historial...
      </div>
    );
  }

  if (historial.length === 0) {
    return (
      <div className="mt-3 text-xs text-gray-500 dark:text-gray-400">
        Sin historial disponible
      </div>
    );
  }

  return (
    <div className="mt-3 bg-purple-50/70 dark:bg-purple-500/10 border border-purple-200 dark:border-purple-500/30 rounded-lg p-3">
      <div className="flex items-center justify-between mb-2">
        <p className="text-xs font-semibold text-purple-900 dark:text-purple-300 flex items-center gap-1">
          <History className="w-3 h-3" />
          Historial del Equipo ({historial.length})
        </p>
        <button
          onClick={() => setShowHistorial(false)}
          className="text-purple-600 dark:text-purple-400 hover:text-purple-900 dark:hover:text-purple-200"
        >
          <X className="w-3 h-3" />
        </button>
      </div>
      <div className="space-y-2 max-h-48 overflow-y-auto">
        {historial.map((entry: any) => {
          const accionConfig: Record<string, { icon: string; color: string }> = {
            CAMBIO_ESTADO_TECNICO: { icon: "🔧", color: "text-blue-700 dark:text-blue-300" },
            CAMBIO_ESTADO_OPERATIVO: { icon: "⚡", color: "text-orange-700 dark:text-orange-300" },
            ASIGNACION: { icon: "👤", color: "text-green-700 dark:text-green-300" },
            ACTUALIZACION: { icon: "✏️", color: "text-purple-700 dark:text-purple-300" },
          };
          const config = accionConfig[entry.accion] || { icon: "📝", color: "text-gray-700 dark:text-gray-300" };

          return (
            <div
              key={entry.id}
              className="text-xs bg-white/50 dark:bg-zinc-900/50 rounded p-2"
            >
              <div className="flex items-start gap-2">
                <span className="text-sm">{config.icon}</span>
                <div className="flex-1 min-w-0">
                  <p className={`font-medium ${config.color}`}>
                    {etiquetaAccionEquipo(entry.accion)}
                  </p>
                  {entry.detalle && (
                    <p className="text-gray-600 dark:text-gray-400 mt-0.5 break-words">
                      {entry.detalle}
                    </p>
                  )}
                  {(entry.estadoTecnicoAnterior && entry.estadoTecnicoNuevo) && (
                    <p className="text-gray-500 dark:text-gray-500 mt-0.5">
                      {etiquetaEstado(entry.estadoTecnicoAnterior)} → {etiquetaEstado(entry.estadoTecnicoNuevo)}
                    </p>
                  )}
                  <p className="text-gray-400 dark:text-gray-500 mt-1">
                    {formatearFechaHoraOGuion(entry.fecha)}
                    {entry.responsable && ` • ${entry.responsable}`}
                  </p>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default function LaboratorioViewPage() {
  const params = useParams();
  const router = useRouter();
  const labId = Number(params.id);
  const searchParams = useSearchParams();
  const queryKey = searchParams.toString();

  const [laboratorio, setLaboratorio] = useState<Laboratorio | null>(null);
  useEtiquetaBreadcrumb(laboratorio ? `Laboratorio ${laboratorio.numero ?? laboratorio.nombre}` : null);
  const [loading, setLoading] = useState(true);
  const [selectedEquipo, setSelectedEquipo] = useState<{
    equipo: Equipo;
    slot?: Slot;
  } | null>(null);
  const [marcaLlegada, dispatchMarcaLlegada] = useReducer(transicionarMarcaLlegada, { ids: [], activa: false, pulsando: false } satisfies EstadoMarcaLlegada);
  const equiposMarcados = marcaLlegada.ids;
  const marcasLlegadaRef = useRef<{ ids: number[]; marca: "falla" | "info" } | null>(null);
  const pulsoTimerRef = useRef<number | null>(null);
  const retiroMarcaTimerRef = useRef<number | null>(null);
  const pulsoEntrada = marcaLlegada.pulsando;
  const [equipoMarcadoNoEncontrado, setEquipoMarcadoNoEncontrado] = useState(false);
  const [tickets, setTickets] = useState<any[]>([]);
  const [loadingTickets, setLoadingTickets] = useState(true);
  const [selectedTicket, setSelectedTicket] = useState<any | null>(null);
  const [generatingPdf, setGeneratingPdf] = useState(false);
  const [generatingQr, setGeneratingQr] = useState(false);
  const [qrTamano, setQrTamano] = useState<"grande" | "mediana" | "pequena">("mediana");
  const { data: session } = useSession();
  const esAdmin = (session?.user as { rol?: string } | undefined)?.rol === "ADMIN";
  const [pdfStatus, setPdfStatus] = useState<{ type: "success" | "error" | "info" | ""; message: string }>({ type: "", message: "" });

  // Detectar ticket desde URL query params
  useEffect(() => {
    if (typeof window === "undefined") return;

    const searchParams = new URLSearchParams(window.location.search);
    const ticketId = searchParams.get("ticket");

    if (ticketId && tickets.length > 0) {
      const ticket = tickets.find(t => t.id === Number(ticketId));
      if (ticket) {
        setSelectedTicket(ticket);
        // Limpiar el parámetro de la URL después de abrir el modal
        const newUrl = window.location.pathname;
        window.history.replaceState({}, "", newUrl);
      }
    }
  }, [tickets]);

  useEffect(() => {
    if (marcasLlegadaRef.current === null) {
      marcasLlegadaRef.current = consumirMarcasEntrada(window.location.href, window.history);
      if (!marcasLlegadaRef.current.ids.length) return;
      dispatchMarcaLlegada({ tipo: "entrada", ids: marcasLlegadaRef.current.ids });
    } else if (queryKey && (searchParams.has("equipo") || searchParams.has("equipos") || searchParams.has("marca"))) {
      const nuevas = consumirMarcasEntrada(window.location.href, window.history);
      if (nuevas.ids.length) {
        marcasLlegadaRef.current = nuevas;
        dispatchMarcaLlegada({ tipo: "entrada", ids: nuevas.ids });
      }
    }
    if (!laboratorio?.layoutJson || !equiposMarcados.length) return;
    const grid = parsearLayoutMiniPlano(laboratorio.layoutJson);
    const encontrados = equiposMarcados.filter((id) => grid.flat().some((slot) => slot.equipoId === id));
    setEquipoMarcadoNoEncontrado(encontrados.length !== equiposMarcados.length);
    if (!encontrados.length) return;
    let secondFrame = 0;
    const firstFrame = requestAnimationFrame(() => {
      secondFrame = requestAnimationFrame(() => {
        const target = document.getElementById(`equipo-slot-${encontrados[0]}`);
        if (!target) return;
        const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        target.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "center", inline: "center" });
        dispatchMarcaLlegada({ tipo: "celda-lista" });
        if (pulsoTimerRef.current !== null) window.clearTimeout(pulsoTimerRef.current);
        if (retiroMarcaTimerRef.current !== null) window.clearTimeout(retiroMarcaTimerRef.current);
        pulsoTimerRef.current = window.setTimeout(() => dispatchMarcaLlegada({ tipo: "pulso-finalizado" }), duracionMarcaReducida(reduceMotion));
        retiroMarcaTimerRef.current = window.setTimeout(() => {
          dispatchMarcaLlegada({ tipo: "timeout" });
          setEquipoMarcadoNoEncontrado(false);
        }, duracionMarcaActiva(reduceMotion));
      });
    });
    return () => {
      cancelAnimationFrame(firstFrame);
      if (secondFrame) cancelAnimationFrame(secondFrame);
      if (pulsoTimerRef.current !== null) window.clearTimeout(pulsoTimerRef.current);
      if (retiroMarcaTimerRef.current !== null) window.clearTimeout(retiroMarcaTimerRef.current);
    };
  }, [laboratorio, queryKey, searchParams, equiposMarcados]);

  function claseMarcaEquipo(equipoId: number) {
    if (!marcaLlegada.activa || !equiposMarcados.includes(equipoId)) return "";
    return pulsoEntrada ? "miniplano-pulse" : "miniplano-ring";
  }

  useEffect(() => {
    if (!equiposMarcados.length) return;
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") { dispatchMarcaLlegada({ tipo: "escape" }); setEquipoMarcadoNoEncontrado(false); } };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [equiposMarcados]);

  // Funciones de carga de datos
  async function fetchData() {
    try {
      const res = await apiFetch(`/api/laboratorios/${labId}`, { cache: "no-store" });
      const data = await res.json();
      setLaboratorio(data);
    } catch (e) {
      console.error("Error al obtener laboratorio:", e);
    } finally {
      setLoading(false);
    }
  }

  async function fetchTickets() {
    try {
      const res = await apiFetch(`/api/tickets?laboratorioId=${labId}`, { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        setTickets(data);
      }
    } catch (e) {
      console.error("Error al obtener tickets:", e);
    } finally {
      setLoadingTickets(false);
    }
  }

  // Equipos del laboratorio que todavía no tienen código QR (el QR solo se
  // creaba en el alta, así que un equipo sin él no se podía imprimir).
  const equiposSinQr = (laboratorio?.layoutJson ?? [])
    .flat()
    .map((s) => s.equipo)
    .filter((eq): eq is Equipo => !!eq && !eq.codigoQR);

  async function generarQrFaltantes() {
    if (equiposSinQr.length === 0) return;
    setGeneratingQr(true);
    setPdfStatus({ type: "", message: "" });
    try {
      const ids = equiposSinQr.map((eq) => eq.id);
      let generados = 0;
      for (let i = 0; i < ids.length; i += 200) {
        const res = await apiFetch("/api/equipos_api/generar-qr", {
          method: "POST",
          headers: { "Content-Type": "application/json", "Idempotency-Key": newUuid() },
          body: JSON.stringify({ equipoIds: ids.slice(i, i + 200) }),
        });
        if (!res.ok) throw new Error("Error al generar los QR");
        generados += ((await res.json())?.generados ?? []).length;
      }
      await fetchData();
      setPdfStatus({ type: "success", message: `Se generaron ${generados} código(s) QR. Ya puedes descargar el PDF.` });
    } catch (e) {
      console.error("Error generando QR:", e);
      setPdfStatus({ type: "error", message: "No se pudieron generar los códigos QR." });
    } finally {
      setGeneratingQr(false);
    }
  }

  async function descargarQrPdf() {
    if (!laboratorio?.layoutJson) return;
    const equiposIds = laboratorio.layoutJson
      .flat()
      .map((s) => s.equipo)
      .filter((eq): eq is Equipo => !!eq && !!eq.codigoQR)
      .map((eq) => eq.id);

    if (equiposIds.length === 0) {
      setPdfStatus({ type: "info", message: equiposSinQr.length > 0 ? "Estos equipos aún no tienen código QR: genéralos primero." : "No hay equipos con QR en este laboratorio." });
      return;
    }

    setGeneratingPdf(true);
    setPdfStatus({ type: "", message: "" });
    try {
      const res = await apiFetch("/api/equipos_api/generar-qr-pdf", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Idempotency-Key": newUuid() },
        body: JSON.stringify({ equipoIds: equiposIds, tamano: qrTamano }),
      });

      if (!res.ok) {
        throw new Error("Error al generar PDF");
      }

      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `qr-lab-${labId}-${Date.now()}.pdf`;
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
      document.body.removeChild(a);

      setPdfStatus({ type: "success", message: `PDF generado con ${equiposIds.length} equipo(s).` });
    } catch (e) {
      console.error("Error generando PDF de QR:", e);
      setPdfStatus({ type: "error", message: "No se pudo generar el PDF de QR." });
    } finally {
      setGeneratingPdf(false);
    }
  }

  // Cargar datos inicialmente
  useEffect(() => {
    fetchData();
    fetchTickets();
  }, [labId]);

  // Tiempo real sync
  useRealtimeSync('equipos-updated', () => {
    console.log(`🔔 Evento recibido en /laboratorios/${labId}, recargando...`);
    fetchData();
    fetchTickets();
  });
  useRealtimeSync('tickets-updated', () => {
    console.log(`🔔 Evento de ticket recibido en /laboratorios/${labId}, recargando tickets...`);
    fetchTickets();
  });

  // Bloquear scroll cuando el modal está abierto
  useEffect(() => {
    if (!selectedEquipo && !selectedTicket) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [selectedEquipo, selectedTicket]);

  if (loading) {
    return <div className="min-h-screen bg-slate-100" aria-busy="true" aria-label="Cargando laboratorio">
      <header className="border-b bg-white shadow-sm"><div className="container mx-auto px-4 py-4"><div className="mb-2 flex items-center gap-4">
        <div aria-hidden="true" className="skeleton-shimmer h-10 w-10 rounded-lg" />
        <div className="space-y-2"><div className="skeleton-shimmer h-7 w-64 max-w-full rounded" /><div className="skeleton-shimmer h-4 w-32 rounded" /></div>
      </div></div></header>
      <main className="container mx-auto px-4 py-6"><div className="grid grid-cols-1 gap-6 md:grid-cols-1 lg:grid-cols-3">
        <div className="lg:col-span-2"><div className="rounded-xl bg-white p-4 shadow md:p-6">
          <div className="mb-4 flex items-center justify-between"><div className="skeleton-shimmer h-6 w-52 rounded" /><div className="skeleton-shimmer h-9 w-40 rounded-lg" /></div>
          <div className="mb-4 w-full overflow-x-auto overflow-y-hidden md:overflow-x-visible"><PlanoSkeleton columnas={5} filas={2} geometria="laboratorio" huecos={[3, 8]} /></div>
          <div className="flex items-center justify-between border-t pt-4"><div className="skeleton-shimmer h-4 w-40 rounded" /><div className="skeleton-shimmer h-4 w-48 rounded" /></div>
        </div></div>
        <div className="lg:col-span-1"><div className="rounded-xl bg-white p-4 shadow md:p-6">
          <div className="mb-4 flex items-center justify-between"><div className="skeleton-shimmer h-6 w-44 rounded" /><div className="skeleton-shimmer h-5 w-7 rounded-full" /></div>
          <div className="space-y-3" aria-hidden="true">{[0, 1, 2].map((row) => <div key={row} className="space-y-2">
            <div className="flex items-center justify-between"><div className="skeleton-shimmer h-4 w-2/3 rounded" /><div className="skeleton-shimmer h-4 w-4 rounded-full" /></div>
            <div className="skeleton-shimmer h-3 w-full rounded" /><div className="skeleton-shimmer h-3 w-4/5 rounded" />
          </div>)}</div>
        </div></div>
      </div></main>
    </div>;
  }

  if (!laboratorio) {
    return (
      <div className="min-h-screen bg-slate-100 flex items-center justify-center">
        <div className="text-center">
          <p className="text-gray-500 mb-4">Laboratorio no encontrado</p>

        </div>
      </div>
    );
  }

  // Función helper para obtener estilos combinando ambos estados
  function getEstiloEquipo(estadoOperativo: EstadoOperativo, estadoTecnico: EstadoTecnico): { slot: string; dot: string } {
    // Si está dado de baja, siempre mostrar como dado de baja
    if (estadoOperativo === "DADO_BAJA") {
      return {
        slot: "bg-gray-600 border-gray-700 text-white dark:bg-zinc-700 dark:border-zinc-500 dark:text-gray-100",
        dot: "bg-gray-600",
      };
    }

    // Priorizar estado técnico para el color
    switch (estadoTecnico) {
      case "OK":
        return estadoOperativo === "ACTIVO" ? {
          slot: "bg-green-50 border-green-300 text-green-700 dark:bg-green-500/20 dark:border-green-400/60 dark:text-green-200",
          dot: "bg-green-500",
        } : {
          slot: "bg-blue-50 border-blue-300 text-blue-700 dark:bg-blue-500/20 dark:border-blue-400/60 dark:text-blue-200",
          dot: "bg-blue-500",
        };
      case "FALLA_REPORTADA":
        return {
          slot: "bg-red-50 border-red-300 text-red-800 dark:bg-red-500/20 dark:border-red-400/60 dark:text-red-200",
          dot: "bg-red-500",
        };
      case "EN_REPARACION":
        return {
          slot: "bg-yellow-50 border-yellow-300 text-yellow-800 dark:bg-yellow-500/20 dark:border-yellow-400/60 dark:text-yellow-200",
          dot: "bg-yellow-500",
        };
      case "REPARADO":
        return {
          slot: "bg-teal-50 border-teal-300 text-teal-800 dark:bg-teal-500/20 dark:border-teal-400/60 dark:text-teal-200",
          dot: "bg-teal-500",
        };
      default:
        return {
          slot: "bg-gray-100 border-gray-300 text-gray-700 dark:bg-zinc-700 dark:border-zinc-600 dark:text-gray-200",
          dot: "bg-gray-400",
        };
    }
  }

  function getEstadoColor(estadoOperativo: EstadoOperativo, estadoTecnico: EstadoTecnico): string {
    return getEstiloEquipo(estadoOperativo, estadoTecnico).dot;
  }

  function getEstadoLabel(tipo: "operativo" | "tecnico", estado: string): string {
    if (tipo === "operativo") {
      switch (estado) {
        case "ACTIVO": return "Activo";
        case "INACTIVO": return "Inactivo";
        case "DADO_BAJA": return "Dado de Baja";
        default: return estado;
      }
    } else {
      switch (estado) {
        case "OK": return "OK";
        case "FALLA_REPORTADA": return "Falla Reportada";
        case "EN_REPARACION": return "En Reparación";
        case "REPARADO": return "Reparado";
        default: return estado;
      }
    }
  }

  function renderSlot(slot: Slot) {
    const baseClasses = "w-[2.8rem] h-[2.8rem] sm:w-14 sm:h-14 md:w-[4.5rem] md:h-[4.5rem] rounded-lg flex items-center justify-center text-xs transition-all";

    // Slot bloqueado
    if (slot.type === "BLOQUEADO") {
      return (
        <div className={`${baseClasses} bg-gray-300 border border-gray-400 grid place-items-center text-[0.55rem] sm:text-xs font-medium text-gray-700 text-center px-1`}>
          {slot.label || "Bloqueado"}
        </div>
      );
    }

    // Pasillo
    if (slot.type === "PASILLO") {
      return (
        <div className={`${baseClasses} bg-gray-50 border border-gray-200 shadow-inner opacity-70`}>
        </div>
      );
    }

    // Proyector sin equipo
    if (slot.type === "PROYECTOR" && !slot.equipo) {
      return (
        <div className={`${baseClasses} bg-purple-50 dark:bg-purple-500/15 border-2 border-dashed border-purple-300 dark:border-purple-400/60`}>
          <Projector className="w-4 h-4 sm:w-5 sm:h-5 md:w-6 md:h-6 text-purple-600 dark:text-purple-200" />
        </div>
      );
    }

    // Proyector con equipo
    if (slot.type === "PROYECTOR" && slot.equipo) {
      const equipo = slot.equipo;
      const estadoStyle = getEstiloEquipo(equipo.estadoOperativo, equipo.estadoTecnico);

      return (
        <Link
          href={hrefDetalleEquipo(equipo.id, esAdmin)!}
          id={`equipo-slot-${equipo.id}`}
          aria-label={`${equipo.codigoQR ?? `Equipo ${equipo.id}`}${equiposMarcados.includes(equipo.id) ? ", equipo marcado" : ""}`}
          onClick={(event) => { if (!esClicNormal(event) || event.detail === 0) return; event.preventDefault(); if (equiposMarcados.includes(equipo.id)) dispatchMarcaLlegada({ tipo: "click" }); setSelectedEquipo({ equipo, slot }); }}
          className={`${baseClasses} border rounded-xl font-semibold hover:scale-[1.04] hover:z-10 relative transition-transform duration-150 ease-out cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-primary)] ${estadoStyle.slot} ${claseMarcaEquipo(equipo.id)}`}
        >
          <TipoIcon iconName={equipo.tipo.icono} className="w-4 h-4 sm:w-5 sm:h-5 md:w-6 md:h-6" />
          {(equipo.estadoTecnico !== "OK" || equipo.estadoOperativo === "DADO_BAJA" || equipo.estadoOperativo === "INACTIVO") && (
            <AlertTriangle className="absolute -top-1 -right-1 w-3 h-3 sm:w-4 sm:h-4 text-red-600 bg-white rounded-full p-0.5" />
          )}
        </Link>
      );
    }

    // Slot vacío
    if (!slot.equipo) {
      const isEmpty = slot.type === "VACIO";
      return (
        <div
          className={`${baseClasses} ${
            isEmpty
              ? "bg-gray-50 border border-gray-200 shadow-inner opacity-70"
              : "bg-white border border-gray-300 rounded-xl shadow-sm"
          } flex items-center justify-center`}
        >
          {(slot.type === "DOCENTE" || slot.type === "ESTUDIANTE") && (
            <Monitor className="w-3 h-3 sm:w-4 sm:h-4 md:w-5 md:h-5 text-gray-400" />
          )}
        </div>
      );
    }

    // Slot con equipo
    const equipo = slot.equipo;
    const estadoStyle = getEstiloEquipo(equipo.estadoOperativo, equipo.estadoTecnico);

    return (
      <Link
        href={hrefDetalleEquipo(equipo.id, esAdmin)!}
        id={`equipo-slot-${equipo.id}`}
        aria-label={`${equipo.codigoQR ?? `Equipo ${equipo.id}`}${equiposMarcados.includes(equipo.id) ? ", equipo marcado" : ""}`}
        onClick={(event) => { if (!esClicNormal(event) || event.detail === 0) return; event.preventDefault(); if (equiposMarcados.includes(equipo.id)) dispatchMarcaLlegada({ tipo: "click" }); setSelectedEquipo({ equipo, slot }); }}
        className={`${baseClasses} border rounded-xl font-semibold hover:scale-[1.04] hover:z-10 relative transition-transform duration-150 ease-out cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-primary)] ${estadoStyle.slot} ${claseMarcaEquipo(equipo.id)}`}
      >
        <TipoIcon iconName={equipo.tipo.icono} className="w-4 h-4 sm:w-5 sm:h-5 md:w-6 md:h-6" />
        {equipo.rol === "DOCENTE" && (
          <User className="absolute -bottom-0.5 -right-0.5 w-4 h-4 sm:w-5 sm:h-5 bg-blue-500 text-white rounded-full p-0.5" />
        )}
        {(equipo.estadoTecnico !== "OK" || equipo.estadoOperativo === "DADO_BAJA" || equipo.estadoOperativo === "INACTIVO") && (
          <AlertTriangle className="absolute -top-1 -right-1 w-3 h-3 sm:w-4 sm:h-4 text-red-600 bg-white rounded-full p-0.5" />
        )}
      </Link>
    );
  }

  const equiposAsignados = laboratorio.layoutJson?.flat().filter((s) => s.equipo && (s.type === "ESTUDIANTE" || s.type === "DOCENTE")).length || 0;
  const totalSlots = laboratorio.layoutJson
    ?.flat()
    .filter((s) => s.type === "ESTUDIANTE" || s.type === "DOCENTE").length || 0;

  return (
    <div className="min-h-screen bg-slate-100">
      {/* Header */}
      <header className="bg-white shadow-sm border-b">
        <div className="container mx-auto px-4 py-4">
          <div className="flex items-center gap-4 mb-2">
            <button
              onClick={() => router.back()}
              className="p-2 hover:bg-gray-100 rounded-lg transition"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div>
              <h1 className="text-2xl font-bold text-gray-800">
                {laboratorio.nombre}
                {laboratorio.numero && (
                  <span className="ml-2 text-sm bg-gray-100 px-2 py-1 rounded">
                    N° {laboratorio.numero}
                  </span>
                )}
              </h1>
              {laboratorio.piso && (
                <p className="text-sm text-gray-600">{laboratorio.piso.nombre}</p>
              )}
            </div>
          </div>
        </div>
      </header>

      {/* Contenido principal */}
      <main className="container mx-auto px-4 py-6">
        <div className="grid grid-cols-1 md:grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Layout del laboratorio (100% en móvil y tablet, 2/3 en desktop) */}
          <div className="lg:col-span-2">
            <div className="bg-white rounded-xl shadow p-4 md:p-6">
              {equipoMarcadoNoEncontrado && (
                <p role="status" className="mb-3 rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
                  {equiposMarcados.length === 1 ? "Ese equipo no está en este laboratorio." : "Algunos equipos no están en este laboratorio."}
                </p>
              )}
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-lg font-semibold">Plano del laboratorio</h2>
                <div className="flex items-center gap-3">
                  {marcaLlegada.activa && equiposMarcados.length > 0 ? (
                    <button type="button" className="text-xs text-gray-600 underline dark:text-gray-300" onClick={() => { dispatchMarcaLlegada({ tipo: "limpiar" }); setEquipoMarcadoNoEncontrado(false); }}>Quitar marcas</button>
                  ) : null}
                  {esAdmin && equiposSinQr.length > 0 && (
                    <button
                      onClick={generarQrFaltantes}
                      disabled={generatingQr}
                      className="flex items-center gap-2 px-3 py-2 text-sm border border-gray-300 rounded-lg hover:bg-gray-50 transition disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      {generatingQr ? "Generando..." : `Generar QR (${equiposSinQr.length})`}
                    </button>
                  )}
                  <select
                    aria-label="Tamaño de etiqueta QR"
                    value={qrTamano}
                    onChange={(event) => setQrTamano(event.target.value as typeof qrTamano)}
                    className="rounded border px-2 text-sm"
                  >
                    <option value="grande">Grande</option>
                    <option value="mediana">Mediana</option>
                    <option value="pequena">Pequeña</option>
                  </select>
                  <button
                    onClick={descargarQrPdf}
                    disabled={generatingPdf}
                    className="flex items-center gap-2 px-3 py-2 text-sm border border-gray-300 rounded-lg hover:bg-gray-50 transition disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <FileDown className="w-4 h-4" />
                    {generatingPdf ? "Generando..." : "PDF de QR"}
                  </button>
                  <Link
                    href={`/admin/laboratorios/${labId}/equipos`}
                    className="flex items-center gap-1 text-blue-600 hover:text-blue-700 font-medium text-sm"
                  >
                    <Settings className="w-4 h-4" />
                    Asignar equipos
                  </Link>
                </div>
              </div>

              {!laboratorio.layoutJson || laboratorio.layoutJson.length === 0 ? (
                <div className="flex flex-col items-center justify-center h-64">
                  <p className="text-gray-500 mb-3 text-sm text-center">
                    Este laboratorio no tiene un layout definido.
                  </p>
                  <Link
                    href={`/admin/laboratorios/${labId}/layout`}
                    className="px-4 py-2 bg-[var(--theme-button-primary-bg)] hover:bg-[var(--theme-button-primary-hover-bg)] text-[var(--theme-button-primary-text)] text-sm rounded-lg shadow-sm transition"
                  >
                    Definir layout
                  </Link>
                </div>
              ) : (
                <>
                  {/* Grid del layout - scroll solo en móvil */}
                  <div className="w-full relative overflow-x-auto md:overflow-x-visible overflow-y-hidden mb-4">
                    <div className="flex flex-col gap-1.5 md:gap-2 min-w-max md:min-w-0 px-1 pt-2 pb-2">
                      {laboratorio.layoutJson.map((row, y) => (
                        <div key={y} className="flex justify-center gap-1.5 md:gap-2">
                          {row.map((slot, x) => (
                            <div key={`${x}-${y}`}>{renderSlot(slot)}</div>
                          ))}
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Estadísticas */}
                  <div className="flex items-center justify-between text-sm pt-4 border-t">
                    <span className="text-gray-600">
                      {equiposAsignados} / {totalSlots} equipos asignados
                    </span>
                    <div className="flex gap-3 text-xs">
                      <span className="flex items-center gap-1">
                        <span className="w-3 h-3 rounded bg-green-500"></span>
                        Activo
                      </span>
                      <span className="flex items-center gap-1">
                        <span className="w-3 h-3 rounded bg-red-500"></span>
                        Falla
                      </span>
                      <span className="flex items-center gap-1">
                        <span className="w-3 h-3 rounded bg-yellow-500"></span>
                        Reparación
                      </span>
                      <span className="flex items-center gap-1">
                        <span className="w-3 h-3 rounded bg-teal-500"></span>
                        Reparado
                      </span>
                    </div>
                  </div>
                  {pdfStatus.message && (
                    <div
                      className={`mt-3 text-sm ${
                        pdfStatus.type === "success"
                          ? "text-green-700"
                          : pdfStatus.type === "error"
                          ? "text-red-700"
                          : "text-gray-600"
                      }`}
                    >
                      {pdfStatus.message}
                    </div>
                  )}
                </>
              )}
            </div>
          </div>

          {/* Historial de fallas (100% en móvil/tablet, 1/3 en desktop) */}
          <div className="lg:col-span-1">
            <div className="bg-white rounded-xl shadow p-4 md:p-6">
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-2">
                  <FileText className="w-5 h-5 text-gray-600" />
                  <h2 className="text-lg font-semibold">Tickets Reportados</h2>
                </div>
                {tickets.length > 0 && (
                  <span className="text-xs bg-red-100 text-red-700 px-2 py-1 rounded-full font-semibold">
                    {tickets.length}
                  </span>
                )}
              </div>

              {loadingTickets ? (
                <div className="flex items-center justify-center py-8">
                  <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-[var(--brand-primary)]"></div>
                </div>
              ) : tickets.length === 0 ? (
                <div className="text-center py-8">
                  <div className="mb-3">
                    <CheckCircle className="w-12 h-12 mx-auto text-green-300 dark:text-green-500" />
                  </div>
                  <p className="text-gray-500 dark:text-gray-400 text-sm mb-1">
                    Sin fallas reportadas
                  </p>
                  <p className="text-gray-400 dark:text-gray-500 text-xs">
                    Este laboratorio no tiene tickets activos
                  </p>
                </div>
              ) : (
                <div className="space-y-3 max-h-[600px] overflow-y-auto pr-2 custom-scrollbar">
                  {partitionTickets(tickets).open.map((ticket) => {
                    const estadoConfig = {
                      PENDIENTE: { bg: "bg-yellow-50 dark:bg-yellow-500/10", border: "border-yellow-200 dark:border-yellow-500/30", text: "text-yellow-700 dark:text-yellow-300", icon: AlertCircle },
                      EN_REVISION: { bg: "bg-blue-50 dark:bg-blue-500/10", border: "border-blue-200 dark:border-blue-500/30", text: "text-blue-700 dark:text-blue-300", icon: Clock },
                      REPARADO: { bg: "bg-green-50 dark:bg-green-500/10", border: "border-green-200 dark:border-green-500/30", text: "text-green-700 dark:text-green-300", icon: CheckCircle },
                      CERRADO: { bg: "bg-slate-100 dark:bg-slate-800", border: "border-slate-200 dark:border-slate-700", text: "text-slate-600 dark:text-slate-300", icon: CheckCircle },
                      CANCELADO: { bg: "bg-red-50 dark:bg-red-500/10", border: "border-red-200 dark:border-red-500/30", text: "text-red-700 dark:text-red-300", icon: XCircle },
                    };
                    const config = estadoConfig[ticket.estado as keyof typeof estadoConfig] || estadoConfig.PENDIENTE;
                    const IconEstado = config.icon;

                    return (
                      <button
                        key={ticket.id}
                        onClick={() => setSelectedTicket(ticket)}
                        className={`w-full text-left p-3 rounded-lg border ${config.border} ${config.bg} transition-all hover:shadow-md cursor-pointer`}
                      >
                        <div className="flex items-start justify-between gap-2 mb-2">
                          <h3 className="font-semibold text-sm text-gray-900 dark:text-white line-clamp-1">
                            {ticket.titulo}
                          </h3>
                          <IconEstado className={`w-4 h-4 flex-shrink-0 ${config.text}`} />
                        </div>

                        {ticket.descripcion && (
                          <p className="text-xs text-gray-600 dark:text-gray-400 mb-2 line-clamp-2">
                            {ticket.descripcion}
                          </p>
                        )}

                        <div className="flex items-center justify-between text-xs">
                          <span className={`font-medium ${config.text}`}>
                            {etiquetaEstado(ticket.estado, ticket.tipo)}
                          </span>
                          <span className="text-gray-500 dark:text-gray-400">
                            {ticket.itemsEquipo?.length || 0} equipo{ticket.itemsEquipo?.length !== 1 ? "s" : ""}
                          </span>
                        </div>

                        {ticket.reportadoPorNombre && (
                          <div className="mt-2 pt-2 border-t border-gray-200/50 dark:border-zinc-700/50">
                            <span className="text-xs text-gray-500 dark:text-gray-400">
                              Reportado por: <span className="font-medium text-gray-700 dark:text-gray-300">{ticket.reportadoPorNombre}</span>
                            </span>
                          </div>
                        )}

                        {ticket.tipo !== "MANTENCION" && <div className="mt-2"><TomadoPor nombre={ticket.asignadoANombre} compacto /></div>}

                        <div className="mt-2 pt-2 border-t border-gray-200/50 dark:border-zinc-700/50">
                          <span className="text-xs text-gray-400 dark:text-gray-500">
                            {formatearFechaHoraOGuion(ticket.fechaReporte)}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                  {partitionTickets(tickets).closed.length > 0 && (
                    <details className="rounded-xl border border-gray-200 dark:border-zinc-700">
                      <summary className="cursor-pointer list-none px-3 py-2 text-sm font-semibold text-gray-600 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--brand-primary)] dark:text-gray-300">
                        › Cerrados ({partitionTickets(tickets).closed.length})
                      </summary>
                      <div className="space-y-2 border-t border-gray-200 p-2 dark:border-zinc-700">
                        {partitionTickets(tickets).closed.map((ticket) => (
                          <button
                            key={ticket.id}
                            type="button"
                            onClick={() => setSelectedTicket(ticket)}
                            className="flex w-full items-center justify-between gap-2 rounded-lg border border-gray-200 bg-gray-50 p-3 text-left dark:border-zinc-700 dark:bg-zinc-900"
                          >
                            <span className="truncate text-sm font-medium">{ticket.titulo}</span>
                            {ticket.tipo !== "MANTENCION" && <TomadoPor nombre={ticket.asignadoANombre} compacto ocultarSinTomar />}
                            <span className={`shrink-0 rounded-full border px-2 py-1 text-xs ${colorEstado(ticket.estado)}`}>
                              {etiquetaEstado(ticket.estado, ticket.tipo)}
                            </span>
                          </button>
                        ))}
                      </div>
                    </details>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </main>

      {/* Modal de información del equipo */}
      {selectedEquipo &&
        createPortal(
          <div className="fixed inset-0 z-[9999]">
            <div
              className="absolute inset-0 bg-black/60"
              onClick={() => setSelectedEquipo(null)}
              aria-hidden="true"
            />
            <div className="relative z-[1] flex min-h-full items-center justify-center p-4">
              <div
                className="bg-white dark:bg-zinc-900 rounded-xl shadow-2xl w-full max-w-md overflow-hidden"
                role="dialog"
                aria-modal="true"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="bg-[var(--brand-primary)] p-6 text-white">
                  <div className="flex items-center justify-between">
                    <h2 className="text-xl font-bold">Información del Equipo</h2>
                    <button
                      onClick={() => setSelectedEquipo(null)}
                      className="text-white hover:bg-white/20 rounded-full p-1 transition"
                    >
                      <X className="w-6 h-6" />
                    </button>
                  </div>
                </div>

                <div className="p-6 space-y-4 max-h-[70vh] overflow-y-auto">
                  <div className="flex items-center gap-3 pb-4 border-b dark:border-zinc-700">
                    <div className="w-12 h-12 bg-gray-100 dark:bg-zinc-800 rounded-lg flex items-center justify-center relative">
                      <TipoIcon iconName={selectedEquipo.equipo.tipo.icono} className="w-6 h-6 text-gray-600 dark:text-gray-300" />
                      {selectedEquipo.equipo.rol === "DOCENTE" && (
                        <User className="absolute bottom-0.5 right-0.5 w-4 h-4 sm:w-5 sm:h-5 bg-blue-500 text-white rounded-full p-0.5" />
                      )}
                      {(selectedEquipo.equipo.estadoTecnico === "FALLA_REPORTADA" || selectedEquipo.equipo.estadoTecnico === "EN_REPARACION" || selectedEquipo.equipo.estadoOperativo === "INACTIVO" || selectedEquipo.equipo.estadoOperativo === "DADO_BAJA") && (
                        <AlertTriangle className="absolute top-0.5 right-0.5 w-3 h-3 sm:w-4 sm:h-4 text-red-600 bg-white rounded-full p-0.5" />
                      )}
                    </div>
                    <div>
                      <p className="text-sm text-gray-500 dark:text-gray-400">Código</p>
                      <p className="text-lg font-semibold dark:text-white">
                        {selectedEquipo.equipo.codigoQR || `#${selectedEquipo.equipo.id}`}
                      </p>
                    </div>
                  </div>

                  <div className="space-y-3">
                    <div>
                      <p className="text-xs text-gray-500 dark:text-gray-400 mb-1">Tipo</p>
                      <p className="font-medium dark:text-white">{selectedEquipo.equipo.tipo.nombre}</p>
                    </div>

                    {selectedEquipo.equipo.marca && (
                      <div>
                        <p className="text-xs text-gray-500 dark:text-gray-400 mb-1">Marca</p>
                        <p className="font-medium dark:text-white">{selectedEquipo.equipo.marca.nombre}</p>
                      </div>
                    )}

                    {selectedEquipo.equipo.modelo && (
                      <div>
                        <p className="text-xs text-gray-500 dark:text-gray-400 mb-1">Modelo</p>
                        <p className="font-medium dark:text-white">{selectedEquipo.equipo.modelo.nombre}</p>
                      </div>
                    )}

                    <div>
                      <p className="text-xs text-gray-500 dark:text-gray-400 mb-1">Estado</p>
                      <div className="flex flex-wrap gap-2">
                        <span
                          className={`inline-block px-3 py-1 rounded-full text-sm font-medium ${
                            selectedEquipo.equipo.estadoOperativo === "ACTIVO"
                              ? "bg-green-100 text-green-700 dark:bg-green-500/20 dark:text-green-300"
                              : selectedEquipo.equipo.estadoOperativo === "INACTIVO"
                              ? "bg-blue-100 text-blue-700 dark:bg-blue-500/20 dark:text-blue-300"
                              : "bg-gray-100 text-gray-700 dark:bg-zinc-700 dark:text-zinc-200"
                          }`}
                        >
                          {etiquetaEstado(selectedEquipo.equipo.estadoOperativo)}
                        </span>
                        <span
                          className={`inline-block px-3 py-1 rounded-full text-sm font-medium ${
                            selectedEquipo.equipo.estadoTecnico === "FALLA_REPORTADA"
                              ? "bg-red-100 text-red-700 dark:bg-red-500/20 dark:text-red-300"
                              : selectedEquipo.equipo.estadoTecnico === "EN_REPARACION"
                              ? "bg-yellow-100 text-yellow-700 dark:bg-yellow-500/20 dark:text-yellow-300"
                              : selectedEquipo.equipo.estadoTecnico === "REPARADO"
                              ? "bg-teal-100 text-teal-700 dark:bg-teal-500/20 dark:text-teal-300"
                              : "bg-green-100 text-green-700 dark:bg-green-500/20 dark:text-green-300"
                          }`}
                        >
                          {etiquetaEstado(selectedEquipo.equipo.estadoTecnico)}
                        </span>
                      </div>
                    </div>

                    {selectedEquipo.equipo.rol && (
                      <div>
                        <p className="text-xs text-gray-500 dark:text-gray-400 mb-1">Rol</p>
                        <span
                          className={`inline-block px-3 py-1 rounded-full text-sm font-medium ${
                            selectedEquipo.equipo.rol === "DOCENTE"
                              ? "bg-blue-100 text-blue-700 dark:bg-blue-500/20 dark:text-blue-300"
                              : "bg-green-100 text-green-700 dark:bg-green-500/20 dark:text-green-300"
                          }`}
                        >
                          {selectedEquipo.equipo.rol}
                        </span>
                      </div>
                    )}

                    {selectedEquipo.equipo.codigoQR && (
                      <div>
                        <p className="text-xs text-gray-500 dark:text-gray-400 mb-2">Código QR</p>
                        <div className="flex flex-col items-center gap-3 p-4 bg-white dark:bg-zinc-800 border border-gray-200 dark:border-zinc-700 rounded-lg">
                          <QRCode
                            value={selectedEquipo.equipo.codigoQR}
                            size={180}
                            level="M"
                          />
                          <p className="font-semibold font-mono text-sm text-gray-700 dark:text-gray-300">
                            {selectedEquipo.equipo.codigoQR}
                          </p>
                        </div>
                      </div>
                    )}

                    <div className="pt-3 border-t dark:border-zinc-700">
                      <p className="text-xs text-gray-500 dark:text-gray-400 mb-2">Estado del QR</p>
                      {selectedEquipo.equipo.codigoQR ? (
                        <div className="bg-green-50 dark:bg-green-500/10 border border-green-200 dark:border-green-500/30 rounded-lg p-3">
                          <div className="flex items-center gap-2">
                            <div className="w-8 h-8 bg-green-100 dark:bg-green-500/20 rounded flex items-center justify-center">
                              <span className="text-green-600 dark:text-green-400 font-bold text-lg">✓</span>
                            </div>
                            <div>
                              <p className="text-sm font-medium text-green-800 dark:text-green-300">QR Generado</p>
                              <p className="text-xs text-green-600 dark:text-green-400 font-mono">
                                {selectedEquipo.equipo.codigoQR}
                              </p>
                            </div>
                          </div>
                        </div>
                      ) : (
                        <div className="bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 rounded-lg p-3">
                          <div className="flex items-center gap-2">
                            <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400" />
                            <p className="text-sm text-amber-800 dark:text-amber-300">QR no generado</p>
                          </div>
                        </div>
                      )}
                    </div>

                    {selectedEquipo.slot && (
                      <div>
                        <p className="text-xs text-gray-500 dark:text-gray-400 mb-1">Posición</p>
                        <p className="font-medium dark:text-white">
                          Fila {selectedEquipo.slot.y + 1}, Columna {selectedEquipo.slot.x + 1}
                        </p>
                      </div>
                    )}
                  </div>
                </div>

                <div className="bg-gray-50 dark:bg-zinc-800 px-6 py-4 flex flex-col gap-2">
                  <div className="flex gap-2">
                    <Link
                      href={hrefDetalleEquipo(selectedEquipo.equipo.id, esAdmin)!}
                      className="flex-1 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-center rounded-lg transition font-medium"
                    >
                      Ver Historial
                    </Link>
                    <button
                      onClick={() => setSelectedEquipo(null)}
                      className="btn-secondary px-4 py-2 rounded-lg transition font-medium"
                    >
                      Cerrar
                    </button>
                  </div>
                  <Link
                    href="/admin/equipos/qr"
                    className="flex items-center justify-center gap-2 px-4 py-2 bg-green-600 hover:bg-green-700 text-white text-center rounded-lg transition font-medium"
                  >
                    <QrCode className="w-4 h-4" />
                    Gestionar Códigos QR
                  </Link>
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* Modal del ticket: el mismo del tablero (chat en vivo y detalle al día) */}
      <TicketDetalleModal ticketId={selectedTicket?.id ?? null} onClose={() => setSelectedTicket(null)} />

      {/* Estilos personalizados para scrollbar */}
      <style jsx>{`
        .custom-scrollbar::-webkit-scrollbar {
          width: 6px;
        }
        .custom-scrollbar::-webkit-scrollbar-track {
          background: #f1f5f9;
          border-radius: 10px;
        }
        .custom-scrollbar::-webkit-scrollbar-thumb {
          background: #cbd5e1;
          border-radius: 10px;
        }
        .custom-scrollbar::-webkit-scrollbar-thumb:hover {
          background: #94a3b8;
        }
      `}</style>
    </div>
  );
}
