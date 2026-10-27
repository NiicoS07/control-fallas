"use client";
import { apiFetch } from "@/lib/api/client";

import React, { useEffect, useRef, useState, useMemo } from "react";
import Link from "next/link";
import { getRealtimeClient, getRealtimeProviderName } from "@/lib/realtime";
import { queryKeys } from "@/lib/realtime/query-keys";
import { useTenantId } from "@/hooks/useRealtimeLabs";
import LoadingSpinner from "@/app/components/LoadingSpinner";
import { Pagination, usePagination } from "@/app/components/Pagination";
import {
  DndContext,
  rectIntersection,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  MouseSensor,
  TouchSensor,
  DragOverlay,
} from "@dnd-kit/core";
import { restrictToWindowEdges, snapCenterToCursor, createSnapModifier } from "@dnd-kit/modifiers";
import { toast } from "sonner";

/* ----------------- Tipos ----------------- */
type Estado = "ok" | "warn" | "down";

interface Piso {
  id: number;
  nombre: string;
  tipo: "LABORATORIO" | "AULA";
  layoutJson?: Casilla[][];
}

interface Aula {
  id: number;
  nombre: string;
  numero?: string;
  pisoId: number | null;
}

interface Casilla {
  id: string;
  label?: string;
  salaId?: number | null;      // 👈 clave única para aulas
  salaNombre?: string | null;  // opcional (solo visual)
  x: number;
  y: number;
  bloqueado?: boolean;
}

/* ----------------- Constantes ----------------- */
const DROP_ID_SIN_ASIGNAR = "sin-asignar";
const gridSize = 80;
const snapToGrid = createSnapModifier(gridSize);

// Paginación responsiva
const EDGE_THRESHOLD_PX = 30;
const PAGE_SWITCH_COOLDOWN_MS = 500; // ✅ Cooldown para control de paginación

// Tamaños fijos
const CELL_PX = 64;
const GAP_PX = 8;

// Flechas
const ARROW_W = 34;
const ARROW_OFFSET = 10;

const RUTA_GESTION_AULAS = "/admin/aulas/gestion";

export default function GestorAulasPage() {
  const tenantId = useTenantId();
  const [pisos, setPisos] = useState<Piso[]>([]);
  const [aulas, setAulas] = useState<Aula[]>([]);
  const [loading, setLoading] = useState(true);

  // Estado de loading para guardar layout
  const [savingLayout, setSavingLayout] = useState(false);

  // Página actual por piso
  const [pageByPiso, setPageByPiso] = useState<Record<number, number>>({});

  // Dirección del último cambio por piso
  const dirByPisoRef = useRef<Record<number, "left" | "right">>({});

  // DragOverlay (única copia visible)
  const [activeAula, setActiveAula] = useState<Aula | null>(null);

  // refs y throttling
  const containerRefs = useRef<Record<number, HTMLDivElement | null>>({});
  const lastFlipRef = useRef<number>(0);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastSaveTimestamp = useRef<number>(0); // Timestamp del último save
  const initialLoadComplete = useRef<boolean>(false); // Flag para saber si ya completó la carga inicial

  // Cols por página RESPONSIVO
  const [colsPerPage, setColsPerPage] = useState(8);

  const mouseSensor = useSensor(MouseSensor, { activationConstraint: { distance: 5 } });
  const touchSensor = useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 5 } });
  const sensors = useSensors(mouseSensor, touchSensor);

  /* ----------------- Init ----------------- */

  useEffect(() => {
    async function fetchData() {
      try {
        const [resPisos, resAulas] = await Promise.all([
          apiFetch("/api/pisos", { cache: "no-store" }),
          apiFetch("/api/aulas", { cache: "no-store" }),
        ]);

        // Manejar errores de API
        if (!resPisos.ok) {
          console.error('❌ Error al cargar pisos:', resPisos.status, resPisos.statusText);
          toast.error('Error al cargar pisos. Por favor recarga la página.');
          setPisos([]);
          setAulas([]);
          setLoading(false);
          return;
        }

        if (!resAulas.ok) {
          console.error('❌ Error al cargar aulas:', resAulas.status, resAulas.statusText);
          toast.error('Error al cargar aulas. Por favor recarga la página.');
          setPisos([]);
          setAulas([]);
          setLoading(false);
          return;
        }

        const allPisos = await resPisos.json();
        const allAulas = await resAulas.json();

        // Validar que sean arrays antes de usar filter
        const pisosData: Piso[] = Array.isArray(allPisos)
          ? allPisos.filter((p: { tipo: string; }) => p.tipo === "AULA")
          : [];
        const aulasData: Aula[] = Array.isArray(allAulas) ? allAulas : [];

        const initialPages: Record<number, number> = {};
        pisosData.forEach((p) => (initialPages[p.id] = 0));

        setPisos(pisosData);
        setAulas(aulasData);
        setPageByPiso(initialPages);
        setLoading(false);

        // Marcar carga inicial como completada después de un pequeño delay
        setTimeout(() => {
          initialLoadComplete.current = true;
          console.log('✅ Carga inicial completada, eventos en tiempo real ahora activos');
        }, 1000);
      } catch (error) {
        console.error('❌ Error crítico al cargar datos:', error);
        toast.error('Error crítico al cargar la aplicación. Por favor recarga la página.');
        setPisos([]);
        setAulas([]);
        setLoading(false);
      }
    }

    fetchData();

    // Sincronización en tiempo real con Firebase o BroadcastChannel
    const client = getRealtimeClient();

    // Debounce para evitar múltiples recargas inmediatas
    const debouncedFetchData = () => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }
      debounceTimerRef.current = setTimeout(() => {
        console.log('♻️ Recargando datos (debounced)...');
        fetchData();
      }, 300); // Esperar 300ms antes de recargar
    };

    const isSocket = getRealtimeProviderName() === "socket";
    const aulasChannels = isSocket ? (tenantId ? [queryKeys.mapGlobal(tenantId)] : []) : ["aulas"];
    const pisosChannels = isSocket ? (tenantId ? [queryKeys.mapGlobal(tenantId)] : []) : ["pisos-updated"];

    const unsubsAulas = aulasChannels.map((channel) => client.subscribe(channel, (data) => {
      console.log('🔔 Evento recibido en /admin/aulas (canal aulas):', data);
      if (data?.type === "aulas-updated" || data?.type === "aula-created" || data?.type === "aula-deleted" || data?.type === "aula-updated") {
        // Ignorar eventos si:
        // 1. No completó la carga inicial (evita duplicación durante carga)
        // 2. Está guardando actualmente
        // 3. Guardó hace menos de 3 segundos (evita recargar inmediatamente después de guardar)

        if (!initialLoadComplete.current) {
          console.log('⏸️ Ignorando evento aulas: Carga inicial no completada');
          return;
        }

        if (savingLayout) {
          console.log('⏸️ Ignorando evento aulas: Guardando actualmente');
          return;
        }

        const timeSinceLastSave = Date.now() - lastSaveTimestamp.current;
        if (lastSaveTimestamp.current > 0 && timeSinceLastSave < 3000) {
          console.log('⏸️ Ignorando evento aulas: Guardó hace', timeSinceLastSave, 'ms (< 3 segundos)');
          return;
        }

        console.log('✅ Recargando por evento aulas (pasaron', timeSinceLastSave, 'ms desde último save)');
        debouncedFetchData();
      }
    }));

    const unsubsPisos = pisosChannels.map((channel) => client.subscribe(channel, (data) => {
      console.log('🔔 Evento pisos-updated recibido en /admin/aulas:', data);

      if (!initialLoadComplete.current) {
        console.log('⏸️ Ignorando evento pisos: Carga inicial no completada');
        return;
      }

      if (savingLayout) {
        console.log('⏸️ Ignorando evento pisos: Guardando actualmente');
        return;
      }

      const timeSinceLastSave = Date.now() - lastSaveTimestamp.current;
      if (lastSaveTimestamp.current > 0 && timeSinceLastSave < 3000) {
        console.log('⏸️ Ignorando evento pisos: Guardó hace', timeSinceLastSave, 'ms (< 3 segundos)');
        return;
      }

      console.log('✅ Recargando por evento pisos (pasaron', timeSinceLastSave, 'ms desde último save)');
      debouncedFetchData();
    }));

    return () => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }
      unsubsAulas.forEach((unsub) => unsub());
      unsubsPisos.forEach((unsub) => unsub());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tenantId]); // Se re-ejecuta si cambia el tenant (necesario para resolver queryKeys reales bajo el provider socket)

  /* ----------------- Responsividad ----------------- */
  useEffect(() => {
    const computeCols = () => {
      const w = window.innerWidth;
      // Ajustamos para que quepa bien en móvil considerando padding del card
      if (w < 400) setColsPerPage(3);        // móviles pequeños: 3 slots
      else if (w < 500) setColsPerPage(4);   // móviles medianos: 4 slots
      else if (w < 640) setColsPerPage(5);   // móviles grandes: 5 slots
      else if (w < 768) setColsPerPage(6);   // tablets pequeñas: 6 slots
      else setColsPerPage(8);                // desktop: 8 slots
    };
    computeCols();
    window.addEventListener("resize", computeCols);
    return () => window.removeEventListener("resize", computeCols);
  }, []);

  const pageWidth = useMemo(
    () => colsPerPage * CELL_PX + (colsPerPage - 1) * GAP_PX,
    [colsPerPage]
  );

  /* ----------------- Helpers ----------------- */
  function totalPagesFor(p: Piso) {
    const cols = p.layoutJson?.[0]?.length ?? 0;
    return Math.max(1, Math.ceil(cols / colsPerPage));
  }

  function sliceRowsForPage(p: Piso, pageIdx: number): Casilla[][] {
    if (!p.layoutJson) return [];
    const start = pageIdx * colsPerPage;
    const end = start + colsPerPage;
    return p.layoutJson.map((fila) => fila.slice(start, end));
  }

  function clamp(n: number, min: number, max: number) {
    return Math.max(min, Math.min(max, n));
  }

  function gridHeightFor(p: Piso) {
    const rows = p.layoutJson?.length ?? 0;
    return rows > 0 ? rows * CELL_PX + (rows - 1) * GAP_PX : CELL_PX;
  }

  // Cambia página y guarda dirección (para animación) con cooldown global
  function setPageAnimated(pisoId: number, newIdx: number) {
    const now = Date.now();
    if (now - lastFlipRef.current < PAGE_SWITCH_COOLDOWN_MS) return;

    setPageByPiso((prev) => {
      const curr = prev[pisoId] ?? 0;
      dirByPisoRef.current[pisoId] = newIdx > curr ? "right" : "left";
      return { ...prev, [pisoId]: newIdx };
    });

    lastFlipRef.current = now;
  }

  /* ----------------- Persistencia ----------------- */
  async function handleSaveLayout(pisoId: number, newGrid: Casilla[][]) {
    setSavingLayout(true);
    try {
      await apiFetch(`/api/pisos/${pisoId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ layoutJson: newGrid }),
      });

      // La sincronización ya se maneja desde el servidor con Firebase
      console.log('✅ Layout guardado, el servidor publicará el evento');
    } finally {
      setSavingLayout(false);
    }
  }

  /* ----------------- Drag & Drop ----------------- */
  function getAulaName(id: number) {
    const a = aulas.find((x) => x.id === id);
    return a ? a.nombre : "Aula";
  }

  function handleDragStart(event: any) {
    const id = Number(event.active.id);
    const aula = aulas.find((a) => a.id === id);
    if (aula) setActiveAula(aula);
  }

  function handleDragMove(event: any) {
    const { draggingRect } = event;
    if (!draggingRect) return;

    // 🔍 Buscar el piso sobre el que está el elemento arrastrado
    // Revisamos TODOS los pisos para ver en cuál está el aula
    for (const piso of pisos) {
      const cont = containerRefs.current[piso.id];
      if (!cont) continue;

      const rect = cont.getBoundingClientRect();

      // Verificar si el aula está sobre este piso (con un poco de margen)
      const isOverPiso =
        draggingRect.top < rect.bottom &&
        draggingRect.bottom > rect.top &&
        draggingRect.left < rect.right + EDGE_THRESHOLD_PX &&
        draggingRect.right > rect.left - EDGE_THRESHOLD_PX;

      if (!isOverPiso) continue;

      const curr = pageByPiso[piso.id] ?? 0;
      const total = totalPagesFor(piso);

      // borde derecho → siguiente página
      if (draggingRect.right > rect.right - EDGE_THRESHOLD_PX && curr < total - 1) {
        setPageAnimated(piso.id, curr + 1);
        return;
      }
      // borde izquierdo → página anterior
      if (draggingRect.left < rect.left + EDGE_THRESHOLD_PX && curr > 0) {
        setPageAnimated(piso.id, curr - 1);
        return;
      }
    }
  }

  function handleDragOver(event: any) {
    const { over } = event;
    if (!over) return;
    const id = String(over.id);

    // ✅ Puntos del pager: permitir cambio de página al arrastrar
    if (id.startsWith("pager-")) {
      const [, pisoStr, idxStr] = id.split("-");
      const pisoId = Number(pisoStr);
      const idx = Number(idxStr);
      const total = totalPagesFor(pisos.find((p) => p.id === pisoId)!);
      const clamped = clamp(idx, 0, total - 1);
      setPageAnimated(pisoId, clamped);
      return;
    }

    // Flechas laterales
    if (id.startsWith("arrow-")) {
      const [, side, pisoStr] = id.split("-");
      const pisoId = Number(pisoStr);

      const curr = pageByPiso[pisoId] ?? 0;
      const total = totalPagesFor(pisos.find((p) => p.id === pisoId)!);

      if (side === "right" && curr < total - 1) {
        setPageAnimated(pisoId, curr + 1);
      }
      if (side === "left" && curr > 0) {
        setPageAnimated(pisoId, curr - 1);
      }
    }
  }

  async function handleDragEnd(event: any) {
    setActiveAula(null);
    const { active, over } = event;
    if (!over) return;

    const aulaId = Number(active.id);

    // Drop sobre celda del piso
    if (
      over.id !== DROP_ID_SIN_ASIGNAR &&
      !String(over.id).startsWith("pager-") &&
      !String(over.id).startsWith("arrow-")
    ) {
      const [targetX, targetY, targetPisoId] = String(over.id).split("-").map(Number);

      // 🔒 BLOQUEAR EVENTOS INMEDIATAMENTE antes de cualquier operación
      const now = Date.now();
      const timeSinceLastSave = now - lastSaveTimestamp.current;
      if (timeSinceLastSave > 1000 || lastSaveTimestamp.current === 0) {
        lastSaveTimestamp.current = now;
        console.log('🔒 Iniciando nuevo bloqueo. Timestamp:', lastSaveTimestamp.current);
      } else {
        console.log('⏩ Operación en curso, manteniendo bloqueo existente. TimeSince:', timeSinceLastSave, 'ms');
      }

      // 1. Primero calcular TODO sin cambiar el estado
      const updatedPisos = pisos.map((p) => ({
        ...p,
        layoutJson: p.layoutJson
          ? p.layoutJson.map((fila) => fila.map((celda) => ({ ...celda })))
          : undefined,
      }));

      const pisoOrigen = updatedPisos.find((p) =>
        p.layoutJson?.some((fila) => fila.some((c) => c.salaId === aulaId))
      );
      const pisoDestino = updatedPisos.find((p) => p.id === targetPisoId);

      if (!pisoDestino || !pisoDestino.layoutJson) {
        return; // No hacer nada
      }

      // celda destino por coordenadas absolutas
      const destinoCelda = pisoDestino.layoutJson
        .flat()
        .find((c) => c.x === targetX && c.y === targetY);

      // 🔒 Si la celda está bloqueada, no permitimos drop
      if (!destinoCelda || destinoCelda.bloqueado) {
        toast.error("❌ No se puede colocar un aula en una zona bloqueada.");
        return;
      }

      const origenCelda = pisoOrigen
        ? pisoOrigen.layoutJson?.flat().find((c) => c.salaId === aulaId)
        : null;

      const aulaDestinoId = destinoCelda.salaId;
      const aulaDestinoNombre = destinoCelda.salaNombre;

      if (aulaDestinoId) {
        // swap
        destinoCelda.salaId = aulaId;
        destinoCelda.salaNombre = getAulaName(aulaId);
        if (origenCelda) {
          origenCelda.salaId = aulaDestinoId;
          origenCelda.salaNombre = aulaDestinoNombre;
        }
      } else {
        // mover
        destinoCelda.salaId = aulaId;
        destinoCelda.salaNombre = getAulaName(aulaId);
        if (origenCelda) {
          origenCelda.salaId = null;
          origenCelda.salaNombre = null;
        }
      }

      // Preparar datos para guardar
      const pisosToSave: { pisoId: number; layoutJson: any[][] }[] = [
        { pisoId: pisoDestino.id, layoutJson: pisoDestino.layoutJson as any[][] }
      ];
      if (pisoOrigen && pisoOrigen.id !== pisoDestino.id && pisoOrigen.layoutJson) {
        pisosToSave.push({ pisoId: pisoOrigen.id, layoutJson: pisoOrigen.layoutJson as any[][] });
      }

      // 2. Ahora sí actualizar el estado
      setPisos(updatedPisos);

      // 3. Guardar en el servidor
      console.log('💾 Guardando', pisosToSave.length, 'pisos y 1 aula');
      const savePromises: Promise<Response>[] = [];

      // Guardar layouts de pisos
      for (const pisoData of pisosToSave) {
        console.log('💾 PUT /api/pisos/' + pisoData.pisoId);
        savePromises.push(
          apiFetch(`/api/pisos/${pisoData.pisoId}`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ layoutJson: pisoData.layoutJson }),
          })
        );
      }

      // Actualizar aula
      console.log('💾 PUT /api/aulas/' + aulaId);
      savePromises.push(
        apiFetch(`/api/aulas/${aulaId}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ pisoId: Number(targetPisoId) }),
        })
      );

      // Esperar a que TODAS las operaciones terminen
      setSavingLayout(true);
      try {
        const responses = await Promise.all(savePromises);

        // Verificar que todas las respuestas sean exitosas
        for (const response of responses) {
          if (!response.ok) {
            const errorText = await response.text().catch(() => "Error desconocido");
            console.error('❌ Error al guardar:', response.status, errorText);
            toast.error(`Error al guardar: ${response.status}`);
            // Recargar para revertir cambios optimistas
            window.location.reload();
            return;
          }
        }

        // 3. Extender el bloqueo ANTES de desactivar savingLayout
        lastSaveTimestamp.current = Date.now();
        console.log('✅ TODAS las operaciones completadas exitosamente. Extendiendo bloqueo a:', lastSaveTimestamp.current);
        toast.success('Aula asignada correctamente', { duration: 2000 });
      } catch (error) {
        console.error('❌ Error crítico al guardar:', error);
        toast.error('Error al guardar los cambios');
        // Recargar para revertir cambios optimistas
        window.location.reload();
        return;
      } finally {
        setSavingLayout(false);
      }
      return;
    }

    // Drop sobre "sin asignar"
    if (over.id === DROP_ID_SIN_ASIGNAR) {
      // 🔒 BLOQUEAR EVENTOS INMEDIATAMENTE
      const now = Date.now();
      const timeSinceLastSave = now - lastSaveTimestamp.current;
      if (timeSinceLastSave > 1000 || lastSaveTimestamp.current === 0) {
        lastSaveTimestamp.current = now;
        console.log('🔒 Iniciando nuevo bloqueo (desasignar). Timestamp:', lastSaveTimestamp.current);
      } else {
        console.log('⏩ Operación en curso, manteniendo bloqueo existente (desasignar). TimeSince:', timeSinceLastSave, 'ms');
      }

      // 1. Preparar las operaciones a realizar
      let pisosToUpdate: { id: number; layoutJson: any[][] }[] = [];

      setPisos((prev) =>
        prev.map((p) => {
          const newLayout = p.layoutJson?.map((fila) =>
            fila.map((c) => (c.salaId === aulaId ? { ...c, salaId: null, salaNombre: null } : c))
          );
          if (newLayout && JSON.stringify(newLayout) !== JSON.stringify(p.layoutJson)) {
            pisosToUpdate.push({ id: p.id, layoutJson: newLayout });
          }
          return { ...p, layoutJson: newLayout };
        })
      );

      // 2. Guardar todos los layouts modificados
      const savePromises: Promise<Response>[] = [];

      for (const piso of pisosToUpdate) {
        savePromises.push(
          apiFetch(`/api/pisos/${piso.id}`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ layoutJson: piso.layoutJson }),
          })
        );
      }

      // 3. Actualizar el aula
      savePromises.push(
        apiFetch(`/api/aulas/${aulaId}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ pisoId: null }),
        })
      );

      // 4. Esperar a que TODO termine
      setSavingLayout(true);
      try {
        const responses = await Promise.all(savePromises);

        // Verificar que todas las respuestas sean exitosas
        for (const response of responses) {
          if (!response.ok) {
            const errorText = await response.text().catch(() => "Error desconocido");
            console.error('❌ Error al desasignar:', response.status, errorText);
            toast.error(`Error al desasignar: ${response.status}`);
            // Recargar para revertir cambios optimistas
            window.location.reload();
            return;
          }
        }

        // 5. Extender bloqueo ANTES de desactivar savingLayout
        lastSaveTimestamp.current = Date.now();
        console.log('✅ Desasignación completada exitosamente. Extendiendo bloqueo a:', lastSaveTimestamp.current);
        toast.success('Aula desasignada correctamente', { duration: 2000 });
      } catch (error) {
        console.error('❌ Error crítico al desasignar:', error);
        toast.error('Error al guardar los cambios');
        // Recargar para revertir cambios optimistas
        window.location.reload();
        return;
      } finally {
        setSavingLayout(false);
      }
      return;
    }
  }

  /* ----------------- Render ----------------- */
  const aulasSinAsignar = aulas.filter(
    (a) =>
      !pisos.some((p) =>
        p.layoutJson?.some((fila) => fila.some((c) => c.salaId === a.id))
      )
  );

  // Paginación para aulas sin asignar - DEBE estar antes del loading return
  const {
    currentPage,
    setCurrentPage,
    totalPages,
    paginatedItems: aulasSinAsignarPaginadas,
    itemsPerPage,
    totalItems,
  } = usePagination(aulasSinAsignar, 15); // 15 items por página

  if (loading) return <LoadingSpinner message="Cargando aulas..." />;

  return (
    <div className="bg-slate-100">
      <header className="max-w-4xl mx-auto px-4 py-6 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold">Gestión de Aulas</h2>
          <p className="text-gray-600">
            Arrastra las aulas sobre los pisos para asignarlas o desasignarlas.
          </p>
          {savingLayout && (
            <p className="text-sm text-blue-600 mt-1">
              Guardando cambios...
            </p>
          )}
        </div>
        <div className="mt-5">
          <Link
            href={RUTA_GESTION_AULAS}
            className="inline-flex items-center justify-center px-1 py-1 rounded-lg bg-[var(--theme-button-primary-bg)] hover:bg-[var(--theme-button-primary-hover-bg)] text-[var(--theme-button-primary-text)] text-sm font-medium shadow"
          >
            Gestionar aulas
          </Link>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-4 pb-10">
        <DndContext
          sensors={sensors}
          collisionDetection={rectIntersection}
          modifiers={[restrictToWindowEdges, snapCenterToCursor]}
          onDragStart={handleDragStart}
          onDragMove={handleDragMove}
          onDragOver={handleDragOver}
          onDragEnd={handleDragEnd}
        >
          {/* SIN ASIGNAR */}
          <section className="bg-white rounded-xl shadow p-4 mb-6">
            <div className="flex items-center justify-between mb-3">
              <h3 className="font-semibold text-gray-700">Aulas sin asignar</h3>
              {aulasSinAsignar.length > 0 && (
                <span className="text-sm text-gray-500">
                  {aulasSinAsignar.length} {aulasSinAsignar.length === 1 ? 'aula' : 'aulas'}
                </span>
              )}
            </div>
            <DroppableSinAsignar>
              {aulasSinAsignar.length === 0 ? (
                <div className="w-full flex flex-col justify-center items-center py-8 text-gray-400 text-sm gap-2">
                  <span>No hay aulas disponibles para asignar.</span>
                  <Link
                    href={RUTA_GESTION_AULAS}
                    className="text-blue-600 hover:underline text-xs font-medium"
                  >
                    Gestionar aulas aquí
                  </Link>
                </div>
              ) : (
                aulasSinAsignarPaginadas.map((aula) => <DraggableAula key={aula.id} aula={aula} />)
              )}
            </DroppableSinAsignar>

            {/* Paginación */}
            {aulasSinAsignar.length > 0 && (
              <Pagination
                currentPage={currentPage}
                totalPages={totalPages}
                onPageChange={setCurrentPage}
                totalItems={totalItems}
                itemsPerPage={itemsPerPage}
                className="mt-4 pt-4 border-t border-gray-200"
              />
            )}
          </section>

          {/* PISOS con paginación */}
          <div className="flex flex-col gap-6">
            {pisos.length === 0 ? (
              <section className="bg-white rounded-xl shadow-sm border border-gray-100 p-4">
                <h2 className="font-semibold text-lg mb-3">Pisos de aulas</h2>
                <div className="flex flex-col items-center justify-center py-12">
                  <p className="text-gray-500 mb-4 text-sm text-center">
                    No existen pisos de tipo Aula registrados.
                  </p>
                  <button
                    onClick={() => (window.location.href = "/admin/pisos")}
                    className="px-4 py-2 bg-[var(--theme-button-primary-bg)] hover:bg-[var(--theme-button-primary-hover-bg)] text-[var(--theme-button-primary-text)] text-sm rounded-lg shadow-sm transition"
                  >
                    Crear piso de aulas
                  </button>
                </div>
              </section>
            ) : (
              pisos.map((p) => {
                const totalPages = totalPagesFor(p);
                const currentPage = clamp(pageByPiso[p.id] ?? 0, 0, totalPages - 1);
                const rows = sliceRowsForPage(p, currentPage);
                const gHeight = gridHeightFor(p);
                const dir = dirByPisoRef.current[p.id] ?? "right";

                // Contador y pluralización
                const countAulas = p.layoutJson?.flat().filter((c) => c.salaId).length || 0;
                const labelAulas = countAulas === 1 ? "aula" : "aulas";

                // Calcular ancho real de la página actual
                const totalCols = p.layoutJson?.[0]?.length ?? 0;
                const start = currentPage * colsPerPage;
                const end = Math.min(start + colsPerPage, totalCols);
                const actualCols = end - start;
                const actualPageWidth = actualCols * CELL_PX + (actualCols - 1) * GAP_PX;

                return (
                  <section
                    key={p.id}
                    className="bg-white rounded-xl shadow-sm border border-gray-100 p-4 flex flex-col gap-3"
                  >
                    <div className="flex items-center justify-between">
                      <h2 className="font-semibold text-lg">{p.nombre}</h2>
                      <span className="text-sm bg-gray-100 px-2 py-1 rounded">
                        {countAulas} {labelAulas}
                      </span>
                    </div>

                    {p.layoutJson ? (
                      <>
                        {/* Contenedor visible de una sola página */}
                        <div
                          ref={(el) => {
                            containerRefs.current[p.id] = el;
                          }}
                          className="relative mx-auto"
                          style={{
                            width: actualPageWidth,
                            minHeight: gHeight,
                          }}
                        >
                          {/* Flechas laterales solo en desktop */}
                          {totalPages > 1 && (
                            <>
                              <ArrowPager
                                id={`arrow-left-${p.id}`}
                                side="left"
                                disabled={currentPage === 0}
                                top={(gHeight - ARROW_W) / 2}
                                onClick={() =>
                                  setPageAnimated(
                                    p.id,
                                    clamp((pageByPiso[p.id] ?? 0) - 1, 0, totalPages - 1)
                                  )
                                }
                              />
                              <ArrowPager
                                id={`arrow-right-${p.id}`}
                                side="right"
                                disabled={currentPage === totalPages - 1}
                                top={(gHeight - ARROW_W) / 2}
                                onClick={() =>
                                  setPageAnimated(
                                    p.id,
                                    clamp((pageByPiso[p.id] ?? 0) + 1, 0, totalPages - 1)
                                  )
                                }
                              />
                            </>
                          )}

                          {/* Grilla (animación dependiente de dirección) */}
                          <div
                            key={`${p.id}-${currentPage}-${dir}`}
                            className={`flex flex-col gap-2 items-center will-change-transform ${
                              dir === "right" ? "page-in-right" : "page-in-left"
                            }`}
                          >
                            {rows.map((fila, y) => (
                              <div key={y} className="flex justify-center gap-2">
                                {fila.map((celda) => (
                                  <DroppableCell key={celda.id} celda={celda} pisoId={p.id}>
                                    {celda.bloqueado ? (
                                      <div className="w-16 h-16 bg-gray-300 border border-gray-400 rounded-xl flex items-center justify-center text-xs text-gray-700 font-medium">
                                        {celda.label || "Bloqueado"}
                                      </div>
                                    ) : celda.salaId ? (
                                      <DraggableAula
                                        aula={{
                                          id: celda.salaId,
                                          nombre: getAulaName(celda.salaId),
                                          pisoId: p.id,
                                        }}
                                        asignado
                                      />
                                    ) : (
                                      <div className="w-16 h-16 bg-white border border-gray-300 rounded-xl shadow-sm flex items-center justify-center text-xs text-gray-400">
                                        {celda.label || ""}
                                      </div>
                                    )}
                                  </DroppableCell>
                                ))}
                              </div>
                            ))}
                          </div>
                        </div>

                        {/* Controles de paginación */}
                        {totalPages > 1 && (
                          <div className="flex items-center justify-center gap-3 mt-3">
                            {/* Flecha izquierda móvil */}
                            <button
                              onClick={() => {
                                setPageAnimated(
                                  p.id,
                                  clamp((pageByPiso[p.id] ?? 0) - 1, 0, totalPages - 1)
                                );
                              }}
                              disabled={currentPage === 0}
                              className="btn-secondary md:hidden w-8 h-8 rounded-full flex items-center justify-center disabled:opacity-50 disabled:cursor-not-allowed active:scale-95 transition"
                            >
                              <span className="text-lg font-bold">‹</span>
                            </button>

                            {/* Indicador con puntos */}
                            <DotPagerDroppable
                              pisoId={p.id}
                              total={totalPages}
                              current={currentPage}
                              onChange={(idx) =>
                                setPageAnimated(p.id, clamp(idx, 0, totalPages - 1))
                              }
                            />

                            {/* Flecha derecha móvil */}
                            <button
                              onClick={() => {
                                setPageAnimated(
                                  p.id,
                                  clamp((pageByPiso[p.id] ?? 0) + 1, 0, totalPages - 1)
                                );
                              }}
                              disabled={currentPage === totalPages - 1}
                              className="btn-secondary md:hidden w-8 h-8 rounded-full flex items-center justify-center disabled:opacity-50 disabled:cursor-not-allowed active:scale-95 transition"
                            >
                              <span className="text-lg font-bold">›</span>
                            </button>
                          </div>
                        )}
                      </>
                    ) : (
                      <p className="text-gray-500 text-sm">Este piso no tiene layout generado.</p>
                    )}
                  </section>
                );
              })
            )}
          </div>

          <DragOverlay dropAnimation={null}>
            {activeAula ? (
              <div className="w-16 h-16 flex flex-col items-center justify-center rounded-xl text-xs text-center border shadow-lg bg-sky-100 border-sky-300 text-sky-800">
                <p className="text-[0.7rem] font-semibold">{activeAula.nombre}</p>
                {activeAula.numero && (
                  <p className="text-[0.65rem] text-sky-700 font-medium">N° {activeAula.numero}</p>
                )}
              </div>
            ) : null}
          </DragOverlay>
        </DndContext>
      </main>

      {/* Animaciones globales */}
      <style jsx global>{`
        @keyframes pageSlideInRight {
          from { opacity: 0; transform: translateX(14px); }
          to   { opacity: 1; transform: translateX(0); }
        }
        @keyframes pageSlideInLeft {
          from { opacity: 0; transform: translateX(-14px); }
          to   { opacity: 1; transform: translateX(0); }
        }
        .page-in-right { animation: pageSlideInRight 220ms cubic-bezier(.2,.8,.2,1); }
        .page-in-left  { animation: pageSlideInLeft  220ms cubic-bezier(.2,.8,.2,1); }
      `}</style>
    </div>
  );
}

/* ---------- Subcomponentes ---------- */

function DroppableCell({
  celda,
  children,
  pisoId,
}: {
  celda: Casilla;
  children?: React.ReactNode;
  pisoId: number;
}) {
  const { isOver, setNodeRef } = useDroppable({ id: `${celda.x}-${celda.y}-${pisoId}` });
  return (
    <div
      ref={setNodeRef}
      className={`w-16 h-16 rounded-xl flex items-center justify-center transition ${
        isOver ? "bg-sky-50 shadow-[0_0_0_2px_rgba(56,189,248,0.6)]" : ""
      }`}
    >
      {children}
    </div>
  );
}

function DroppableSinAsignar({ children }: { children: React.ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id: DROP_ID_SIN_ASIGNAR });
  return (
    <div
      ref={setNodeRef}
      className={`relative min-h-[120px] flex flex-wrap gap-2 rounded-lg p-3 border-2 transition ${
        isOver ? "border-sky-500 bg-sky-50" : "border-dashed border-gray-300 bg-gray-50"
      }`}
    >
      {children}
    </div>
  );
}

function DraggableAula({ aula, asignado = false }: { aula: Aula; asignado?: boolean }) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({ id: aula.id });

  const style: React.CSSProperties = {
    transform: transform ? `translate3d(${transform.x}px, ${transform.y}px, 0)` : undefined,
    visibility: isDragging ? "hidden" : "visible",
    transition: isDragging ? "transform 0.02s linear" : "transform 0.15s ease-out",
  };

  return (
    <div
      ref={setNodeRef}
      {...listeners}
      {...attributes}
      style={style}
      className={`w-16 h-16 flex flex-col items-center justify-center rounded-xl text-xs text-center cursor-move border shadow-sm transition ${
        asignado ? "bg-sky-100 border-sky-300 text-sky-800" : "bg-white border-gray-300 text-gray-700"
      }`}
    >
      <p className="text-[0.7rem] font-semibold break-words max-w-full">{aula.nombre}</p>
      {aula.numero && <p className="text-[0.65rem] text-sky-700 font-medium">N° {aula.numero}</p>}
    </div>
  );
}

/* ---------- Indicador de páginas (puntos droppables) ---------- */

function DotPagerDroppable({
  pisoId,
  total,
  current,
  onChange,
}: {
  pisoId: number;
  total: number;
  current: number;
  onChange: (idx: number) => void;
}) {
  if (total <= 1) return null;

  const DOT = 10;
  const GAP = 12;
  const trackWidth = DOT + (total - 1) * GAP;

  useEffect(() => {
    const handler = (e: any) => {
      if (e?.detail?.pisoId === pisoId) onChange(e.detail.idx);
    };
    window.addEventListener("pager-click", handler);
    return () => window.removeEventListener("pager-click", handler);
  }, [pisoId, onChange]);

  return (
    <div className="flex justify-center select-none">
      <div className="relative" style={{ width: trackWidth, height: DOT }}>
        {/* Puntos grises droppables */}
        {Array.from({ length: total }).map((_, i) => (
          <DotDrop key={i} pisoId={pisoId} idx={i} left={i * GAP} />
        ))}

        {/* Punto rojo que viaja */}
        <span
          className="absolute top-1/2 -translate-y-1/2 rounded-full bg-[var(--brand-primary)] shadow-sm pointer-events-none will-change-transform"
          style={{
            width: DOT,
            height: DOT,
            transform: `translate3d(${current * GAP}px, -50%, 0)`,
            transition: "transform 220ms cubic-bezier(.2,.8,.2,1)",
          }}
        />
      </div>
    </div>
  );
}

function DotDrop({ pisoId, idx, left }: { pisoId: number; idx: number; left: number }) {
  // ✅ Droppable y clickeable (con cooldown global en setPageAnimated)
  const { setNodeRef, isOver } = useDroppable({ id: `pager-${pisoId}-${idx}` });

  return (
    <span
      ref={setNodeRef}
      className={`absolute top-1/2 -translate-y-1/2 rounded-full transition-colors cursor-pointer ${
        isOver ? "bg-gray-400" : "bg-gray-300 hover:bg-gray-400"
      }`}
      style={{ left, width: 6, height: 6 }}
      onClick={(e) => {
        e.stopPropagation();
        const ev = new CustomEvent("pager-click", { detail: { pisoId, idx } });
        window.dispatchEvent(ev);
      }}
    />
  );
}

/* ---------- Flechas laterales (droppables + click) ---------- */

function ArrowPager({
  id,
  side,
  disabled,
  top,
  onClick,
}: {
  id: string;
  side: "left" | "right";
  disabled: boolean;
  top: number;
  onClick: () => void;
}) {
  const { setNodeRef, isOver } = useDroppable({ id });

  const common =
    "hidden md:flex absolute z-10 rounded-full items-center justify-center transition select-none";
  const enabledBase =
    "bg-white text-gray-700 border-2 border-gray-300 shadow-md hover:bg-gray-50 hover:border-gray-400 active:scale-95";
  const disabledBase = "bg-gray-100 text-gray-400 border-2 border-gray-200 opacity-50";
  const glow = isOver && !disabled ? "ring-2 ring-sky-400 shadow-lg" : "";

  // Flechas siempre afuera en desktop
  const sideClasses = side === "left" ? "-left-[44px]" : "-right-[44px]";

  const style: React.CSSProperties = {
    width: ARROW_W,
    height: ARROW_W,
    top,
    cursor: disabled ? "not-allowed" : "pointer",
  };

  return (
    <button
      id={id}
      ref={setNodeRef}
      type="button"
      className={`${common} ${sideClasses} ${disabled ? disabledBase : enabledBase} ${glow}`}
      style={style}
      onClick={() => !disabled && onClick()}
      aria-label={side === "left" ? "Página anterior" : "Página siguiente"}
      title={side === "left" ? "Página anterior" : "Página siguiente"}
    >
      <span className="text-lg font-bold leading-none">{side === "left" ? "‹" : "›"}</span>
    </button>
  );
}
