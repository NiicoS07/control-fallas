"use client";
import { newUuid } from "@/lib/uuid";
import { apiFetch } from "@/lib/api/client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Download, QrCode, Loader2, CheckCircle2, Clock } from "lucide-react";
import { Pagination, usePagination } from "@/app/components/Pagination";
import { formatearFechaOGuion } from "@/lib/fechas";

type Equipo = {
  id: number;
  codigoQR: string | null;
  qrImpreso: boolean;
  qrImpresoFecha: string | null;
  tipo?: { nombre: string } | string;
  marca?: { nombre: string } | null;
  modelo?: { nombre: string } | null;
  estado: string;
  laboratorioId?: number | null;
  aulaId?: number | null;
  laboratorio?: { id: number; nombre: string } | null;
  aula?: { id: number; nombre: string } | null;
};

type Laboratorio = {
  id: number;
  nombre: string;
  numero?: string;
};

type Aula = {
  id: number;
  nombre: string;
  numero?: string;
};

/* ---------- Modal genérico ---------- */
function Modal({
  open,
  title,
  description,
  confirmText = "Aceptar",
  cancelText,
  variant = "default",
  onClose,
  onConfirm,
}: {
  open: boolean;
  title: string;
  description?: string | React.ReactNode;
  confirmText?: string;
  cancelText?: string;
  variant?: "default" | "danger" | "success";
  onClose: () => void;
  onConfirm?: () => void;
}) {
  if (!open) return null;
  const color =
    variant === "danger" ? "bg-red-600 hover:bg-red-700" : variant === "success" ? "bg-green-600 hover:bg-green-700" : "bg-gray-800 hover:bg-gray-900";
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4">
      <div className="w-full max-w-md rounded-xl bg-white shadow-lg">
        <div className="border-b px-5 py-4">
          <h3 className="text-lg font-semibold">{title}</h3>
        </div>
        <div className="px-5 py-4 text-sm text-gray-700">{description}</div>
        <div className="flex items-center justify-end gap-2 px-5 py-4 border-t">
          {cancelText && (
            <button onClick={onClose} className="btn-secondary h-9 rounded-lg px-3 text-sm">
              {cancelText}
            </button>
          )}
          <button
            onClick={() => {
              if (onConfirm) onConfirm();
              else onClose();
            }}
            className={`h-9 rounded-lg px-3 text-sm text-white ${color}`}
          >
            {confirmText}
          </button>
        </div>
      </div>
    </div>
  );
}

export default function QREquiposPage() {
  const [equipos, setEquipos] = useState<Equipo[]>([]);
  const [equiposSinQr, setEquiposSinQr] = useState<Equipo[]>([]);
  const [generandoQr, setGenerandoQr] = useState(false);
  const [loading, setLoading] = useState(true);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [generatingPDF, setGeneratingPDF] = useState(false);
  const [filtro, setFiltro] = useState<"todos" | "pendientes" | "impresos" | "sin_qr">("todos");

  // Filtros de ubicación
  const [laboratorios, setLaboratorios] = useState<Laboratorio[]>([]);
  const [labsConEquipos, setLabsConEquipos] = useState<Laboratorio[]>([]);
  const [aulas, setAulas] = useState<Aula[]>([]);
  const [tipoUbicacion, setTipoUbicacion] = useState<"" | "laboratorio" | "aula" | "sin_ubicacion">("");
  const [laboratorioSeleccionado, setLaboratorioSeleccionado] = useState<number | null>(null);
  const [aulaSeleccionada, setAulaSeleccionada] = useState<number | null>(null);

  // Estados para modales
  const [modalOpen, setModalOpen] = useState(false);
  const [modalConfig, setModalConfig] = useState<{
    title: string;
    description?: React.ReactNode;
    variant?: "default" | "danger" | "success";
  }>({ title: "" });

  useEffect(() => {
    cargarEquipos();
    cargarLaboratorios();
    cargarAulas();
  }, []);

  const cargarLaboratorios = async () => {
    try {
      const res = await apiFetch("/api/laboratorios", { cache: "no-store" });
      if (!res.ok) throw new Error(String(res.status));
      const data = await res.json();
      setLaboratorios(data);
    } catch (e) {
      console.error("Error al cargar laboratorios:", e);
      setLaboratorios([]);
    }
  };

  const cargarAulas = async () => {
    try {
      const res = await apiFetch("/api/aulas", { cache: "no-store" });
      if (!res.ok) throw new Error(String(res.status));
      const data = await res.json();
      setAulas(data);
    } catch (e) {
      console.error("Error al cargar aulas:", e);
      setAulas([]);
    }
  };

  const cargarEquipos = async () => {
    setLoading(true);
    try {
      // Agregar timestamp para evitar cache del navegador
      const res = await apiFetch(`/api/equipos_api?_=${Date.now()}`, {
        cache: "no-store",
        headers: {
          'Cache-Control': 'no-cache',
        }
      });
      if (!res.ok) throw new Error(String(res.status));
      const data = (await res.json()) as Equipo[];
      // Filtrar solo equipos con codigoQR
      const conQR = data.filter((e) => e.codigoQR);
      setEquipos(conQR);
      // Los que no tienen QR se listan aparte (filtro "Sin QR") para generarles uno.
      setEquiposSinQr(data.filter((e) => !e.codigoQR));

      // Laboratorios con equipos con QR
      const labsSet = new Map<number, { id: number; nombre: string }>();
      conQR.forEach((eq) => {
        if (eq.laboratorio?.id) {
          labsSet.set(eq.laboratorio.id, { id: eq.laboratorio.id, nombre: eq.laboratorio.nombre });
        }
      });
      setLabsConEquipos(Array.from(labsSet.values()));
    } catch (e) {
      console.error("Error al obtener equipos:", e);
      setEquipos([]);
      setLabsConEquipos([]);
    } finally {
      setLoading(false);
    }
  };

  const toggleEquipo = (id: number) => {
    const newSet = new Set(selectedIds);
    if (newSet.has(id)) {
      newSet.delete(id);
    } else {
      newSet.add(id);
    }
    setSelectedIds(newSet);
  };

  const toggleAll = () => {
    if (selectedIds.size === equiposFiltrados.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(equiposFiltrados.map((e) => e.id)));
    }
  };

  // Filtrar equipos según el estado de impresión y ubicación
  const equiposFiltrados = (filtro === "sin_qr" ? equiposSinQr : equipos).filter((e) => {
    // Filtro de estado de impresión
    if (filtro === "pendientes" && e.qrImpreso) return false;
    if (filtro === "impresos" && !e.qrImpreso) return false;

    // Filtro de tipo de ubicación
    if (tipoUbicacion === "laboratorio") {
      // Solo mostrar equipos que tengan laboratorio
      if (!e.laboratorio) return false;

      // Si hay un laboratorio específico seleccionado, filtrar por ese
      if (laboratorioSeleccionado !== null && e.laboratorio.id !== laboratorioSeleccionado) {
        return false;
      }
    } else if (tipoUbicacion === "aula") {
      // Solo mostrar equipos que tengan aula
      if (!e.aula) return false;

      // Si hay un aula específica seleccionada, filtrar por esa
      if (aulaSeleccionada !== null && e.aula.id !== aulaSeleccionada) {
        return false;
      }
    } else if (tipoUbicacion === "sin_ubicacion") {
      // Solo mostrar equipos sin ubicación
      if (e.laboratorio || e.aula) return false;
    }

    return true;
  });

  const {
    currentPage,
    setCurrentPage,
    totalPages,
    paginatedItems: equiposPaginados,
    itemsPerPage,
    totalItems,
  } = usePagination(equiposFiltrados, 15);

  const equiposPendientes = equipos.filter((e) => !e.qrImpreso).length;
  const equiposImpresos = equipos.filter((e) => e.qrImpreso).length;
  const [modalLabOpen, setModalLabOpen] = useState(false);
  const [laboratorioDescarga, setLaboratorioDescarga] = useState<string>("");
  const [generatingByLab, setGeneratingByLab] = useState(false);

  const showModal = (title: string, description?: React.ReactNode, variant: "default" | "danger" | "success" = "default") => {
    setModalConfig({ title, description, variant });
    setModalOpen(true);
  };

  const generarPDFPorLaboratorio = async () => {
    if (!laboratorioDescarga) {
      showModal("Selecciona un laboratorio", "Elige un laboratorio para descargar sus códigos.", "danger");
      return;
    }

    const labId = Number(laboratorioDescarga);
    const ids = equipos.filter((e) => e.laboratorio?.id === labId && e.codigoQR).map((e) => e.id);

    if (ids.length === 0) {
      showModal("Sin equipos con QR", "Este laboratorio no tiene equipos con código QR.", "danger");
      return;
    }

    setGeneratingByLab(true);
    try {
      const res = await apiFetch("/api/equipos_api/generar-qr-pdf", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Idempotency-Key": newUuid() },
        body: JSON.stringify({ equipoIds: ids }),
      });

      if (!res.ok) {
        throw new Error("Error al generar PDF");
      }

      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `equipos-qr-lab-${labId}-${Date.now()}.pdf`;
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
      document.body.removeChild(a);

      await new Promise((r) => setTimeout(r, 500));
      await cargarEquipos();
      showModal(
        "PDF generado exitosamente",
        <>
          <p className="mb-2">Se generó el PDF con los equipos del laboratorio seleccionado.</p>
          <p className="text-gray-600">Los equipos han sido marcados como impresos.</p>
        </>,
        "success"
      );
    } catch (error) {
      console.error("Error al generar PDF por laboratorio:", error);
      showModal("Error al generar PDF", "Ocurrió un problema al generar el archivo.", "danger");
    } finally {
      setGeneratingByLab(false);
      setModalLabOpen(false);
      setLaboratorioDescarga("");
    }
  };

  const generarQrSeleccionados = async () => {
    if (selectedIds.size === 0) {
      showModal("Selección vacía", "Selecciona al menos un equipo sin QR.", "danger");
      return;
    }
    setGenerandoQr(true);
    try {
      const ids = Array.from(selectedIds);
      let generados = 0;
      // El servidor acepta hasta 200 equipos por llamada.
      for (let i = 0; i < ids.length; i += 200) {
        const res = await apiFetch("/api/equipos_api/generar-qr", {
          method: "POST",
          headers: { "Content-Type": "application/json", "Idempotency-Key": newUuid() },
          body: JSON.stringify({ equipoIds: ids.slice(i, i + 200) }),
        });
        if (!res.ok) throw new Error("Error al generar los QR");
        const body = await res.json();
        // apiFetch ya entrega la carga útil sin el envoltorio { data, meta }.
        generados += (body?.generados ?? []).length;
      }
      setSelectedIds(new Set());
      await cargarEquipos();
      showModal(
        "QR generados",
        <>
          <p className="mb-2">Se generaron <strong>{generados}</strong> {generados === 1 ? "código QR" : "códigos QR"}.</p>
          <p className="text-gray-600">Los equipos ya aparecen en &quot;Pendientes&quot;, listos para descargar el PDF.</p>
        </>,
        "success"
      );
    } catch (error) {
      console.error("Error:", error);
      showModal("Error al generar los QR", "No se pudieron generar los códigos. Intenta nuevamente.", "danger");
    } finally {
      setGenerandoQr(false);
    }
  };

  const generarPDF = async () => {
    if (selectedIds.size === 0) {
      showModal("Selección vacía", "Por favor, selecciona al menos un equipo para generar el PDF.", "danger");
      return;
    }

    setGeneratingPDF(true);
    try {
      const res = await apiFetch("/api/equipos_api/generar-qr-pdf", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Idempotency-Key": newUuid() },
        body: JSON.stringify({ equipoIds: Array.from(selectedIds) }),
      });

      if (!res.ok) {
        throw new Error("Error al generar PDF");
      }

      // Descargar el PDF
      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `equipos-qr-${new Date().getTime()}.pdf`;
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
      document.body.removeChild(a);

      // Esperar un momento para asegurar que la BD se actualizó
      await new Promise(resolve => setTimeout(resolve, 500));

      // Guardar cantidad antes de limpiar
      const cantidadGenerada = Array.from(selectedIds).length;

      // Limpiar selección y recargar equipos para actualizar el estado
      setSelectedIds(new Set());
      await cargarEquipos();

      // Mostrar mensaje de éxito
      showModal(
        "PDF generado exitosamente",
        <>
          <p className="mb-2">Se generó el PDF con <strong>{cantidadGenerada}</strong> {cantidadGenerada === 1 ? "equipo" : "equipos"}.</p>
          <p className="text-gray-600">Los equipos han sido marcados como impresos y ahora aparecerán en el filtro "Impresos".</p>
        </>,
        "success"
      );
    } catch (error) {
      console.error("Error:", error);
      showModal(
        "Error al generar PDF",
        "Ocurrió un error al intentar generar el PDF. Por favor, intenta nuevamente.",
        "danger"
      );
    } finally {
      setGeneratingPDF(false);
    }
  };

  return (
    <div className="p-6 lg:pl-4 space-y-6">
      {/* Modal */}
      <Modal
        open={modalOpen}
        title={modalConfig.title}
        description={modalConfig.description}
        confirmText="Entendido"
        variant={modalConfig.variant ?? "default"}
        onClose={() => setModalOpen(false)}
      />

      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <div className="flex items-center gap-3">
            <Link
              href="/admin/equipos"
              className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-gray-300 hover:bg-gray-50"
            >
              <ArrowLeft className="w-4 h-4" />
            </Link>
            <h1 className="text-2xl font-semibold">Códigos QR de Equipos</h1>
          </div>
          <p className="text-sm text-gray-600 mt-1 ml-12">
            Selecciona los equipos para generar sus códigos QR en PDF
          </p>
        </div>

        <div className="flex flex-col sm:flex-row gap-2">
          {filtro === "sin_qr" ? (
            <button
              onClick={generarQrSeleccionados}
              disabled={selectedIds.size === 0 || generandoQr}
              className="inline-flex items-center justify-center gap-2 h-10 px-4 rounded-lg bg-[var(--theme-button-primary-bg)] hover:bg-[var(--theme-button-primary-hover-bg)] text-[var(--theme-button-primary-text)] font-medium shadow disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {generandoQr ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Generando QR...
                </>
              ) : (
                <>Generar QR ({selectedIds.size})</>
              )}
            </button>
          ) : (
            <button
              onClick={generarPDF}
              disabled={selectedIds.size === 0 || generatingPDF}
              className="inline-flex items-center justify-center gap-2 h-10 px-4 rounded-lg bg-[var(--theme-button-primary-bg)] hover:bg-[var(--theme-button-primary-hover-bg)] text-[var(--theme-button-primary-text)] font-medium shadow disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {generatingPDF ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Generando PDF...
                </>
              ) : (
                <>
                  <Download className="w-4 h-4" />
                  Descargar PDF ({selectedIds.size})
                </>
              )}
            </button>
          )}

          <button
            onClick={() => setModalLabOpen(true)}
            className="inline-flex items-center justify-center gap-2 h-10 px-4 rounded-lg border border-gray-300 bg-white text-gray-800 hover:bg-gray-50 font-medium shadow"
          >
            <Download className="w-4 h-4" />
            Descargar Códigos por Espacio
          </button>
        </div>
      </div>

      <div className="bg-white border rounded-xl p-5 shadow-sm">
        {/* Filtros de estado de impresión */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-4 pb-4 border-b">
          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => { setFiltro("todos"); setSelectedIds(new Set()); }}
              className={`px-4 py-2 rounded-lg text-sm font-medium transition ${
                filtro === "todos"
                  ? "bg-[var(--brand-primary)] text-white"
                  : "bg-gray-100 text-gray-700 hover:bg-gray-200"
              }`}
            >
              Todos ({equipos.length})
            </button>
            <button
              onClick={() => { setFiltro("pendientes"); setSelectedIds(new Set()); }}
              className={`px-4 py-2 rounded-lg text-sm font-medium transition inline-flex items-center gap-2 ${
                filtro === "pendientes"
                  ? "bg-amber-600 text-white"
                  : "bg-gray-100 text-gray-700 hover:bg-gray-200"
              }`}
            >
              <Clock className="w-4 h-4" />
              Pendientes ({equiposPendientes})
            </button>
            <button
              onClick={() => { setFiltro("impresos"); setSelectedIds(new Set()); }}
              className={`px-4 py-2 rounded-lg text-sm font-medium transition inline-flex items-center gap-2 ${
                filtro === "impresos"
                  ? "bg-green-600 text-white"
                  : "bg-gray-100 text-gray-700 hover:bg-gray-200"
              }`}
            >
              <CheckCircle2 className="w-4 h-4" />
              Impresos ({equiposImpresos})
            </button>
            <button
              onClick={() => { setFiltro("sin_qr"); setSelectedIds(new Set()); }}
              className={`px-4 py-2 rounded-lg text-sm font-medium transition inline-flex items-center gap-2 ${
                filtro === "sin_qr"
                  ? "bg-gray-800 text-white"
                  : "bg-gray-100 text-gray-700 hover:bg-gray-200"
              }`}
            >
              Sin QR ({equiposSinQr.length})
            </button>
          </div>
          <button
            onClick={toggleAll}
            className="text-sm text-[var(--brand-primary)] hover:text-[var(--brand-accent)] font-medium"
          >
            {selectedIds.size === equiposFiltrados.length
              ? "Deseleccionar todos"
              : "Seleccionar todos"}
          </button>
        </div>

        {/* Filtros de ubicación */}
        <div className="flex flex-col gap-4 mb-5 pb-4 border-b">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">
              Tipo de ubicación
            </label>
            <div className="flex gap-2 flex-wrap">
              <button
                onClick={() => {
                  setTipoUbicacion("");
                  setLaboratorioSeleccionado(null);
                  setAulaSeleccionada(null);
                }}
                className={`px-4 py-2 rounded-lg text-sm font-medium transition ${
                  tipoUbicacion === ""
                    ? "bg-green-500 text-white"
                    : "bg-gray-100 text-gray-700 hover:bg-gray-200"
                }`}
              >
                Todas las ubicaciones
              </button>
              <button
                onClick={() => {
                  setTipoUbicacion("laboratorio");
                  setAulaSeleccionada(null);
                  setLaboratorioSeleccionado(null);
                }}
                className={`px-4 py-2 rounded-lg text-sm font-medium transition ${
                  tipoUbicacion === "laboratorio"
                    ? "bg-blue-600 text-white"
                    : "bg-gray-100 text-gray-700 hover:bg-gray-200"
                }`}
              >
                Laboratorios
              </button>
              <button
                onClick={() => {
                  setTipoUbicacion("aula");
                  setLaboratorioSeleccionado(null);
                  setAulaSeleccionada(null);
                }}
                className={`px-4 py-2 rounded-lg text-sm font-medium transition ${
                  tipoUbicacion === "aula"
                    ? "bg-purple-600 text-white"
                    : "bg-gray-100 text-gray-700 hover:bg-gray-200"
                }`}
              >
                Aulas
              </button>
              <button
                onClick={() => {
                  setTipoUbicacion("sin_ubicacion");
                  setLaboratorioSeleccionado(null);
                  setAulaSeleccionada(null);
                }}
                className={`px-4 py-2 rounded-lg text-sm font-medium transition ${
                  tipoUbicacion === "sin_ubicacion"
                    ? "bg-gray-600 text-white"
                    : "bg-gray-100 text-gray-700 hover:bg-gray-200"
                }`}
              >
                Sin ubicación
              </button>
            </div>
          </div>

          {tipoUbicacion === "laboratorio" && (
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">
                Selecciona un laboratorio
              </label>
              <select
                value={laboratorioSeleccionado ?? ""}
                onChange={(e) => {
                  const value = e.target.value;
                  setLaboratorioSeleccionado(value ? Number(value) : null);
                }}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
              >
                <option value="">Todos los laboratorios</option>
                {laboratorios.map((lab) => (
                  <option key={lab.id} value={lab.id}>
                    {lab.nombre} {lab.numero ? `- ${lab.numero}` : ""}
                  </option>
                ))}
              </select>
            </div>
          )}

          {tipoUbicacion === "aula" && (
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">
                Selecciona un aula
              </label>
              <select
                value={aulaSeleccionada ?? ""}
                onChange={(e) => {
                  const value = e.target.value;
                  setAulaSeleccionada(value ? Number(value) : null);
                }}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-purple-500 focus:border-transparent"
              >
                <option value="">Todas las aulas</option>
                {aulas.map((aula) => (
                  <option key={aula.id} value={aula.id}>
                    {aula.nombre} {aula.numero ? `- ${aula.numero}` : ""}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-medium">
            Equipos disponibles ({equiposFiltrados.length})
          </h2>
        </div>

        {loading ? (
          <div className="flex items-center justify-center py-12">
            <Loader2 className="w-6 h-6 animate-spin text-gray-400" />
            <span className="ml-2 text-gray-600">Cargando equipos...</span>
          </div>
        ) : (filtro === "sin_qr" ? equiposSinQr : equipos).length === 0 ? (
          <div className="text-center py-12">
            <QrCode className="w-12 h-12 mx-auto text-gray-300 mb-3" />
            <p className="text-gray-600">{filtro === "sin_qr" ? "Todos los equipos ya tienen código QR" : "No hay equipos con código QR"}</p>
            {filtro !== "sin_qr" && equiposSinQr.length > 0 && (
              <p className="text-sm text-gray-500 mt-1">Hay {equiposSinQr.length} {equiposSinQr.length === 1 ? "equipo sin QR" : "equipos sin QR"}: usa el filtro &quot;Sin QR&quot; para generarlos.</p>
            )}
          </div>
        ) : (
          <div className="space-y-2">
            {equiposPaginados.map((equipo) => {
              const tipoTxt =
                typeof equipo.tipo === "string"
                  ? equipo.tipo
                  : equipo.tipo?.nombre ?? "—";
              const isSelected = selectedIds.has(equipo.id);

              return (
                <label
                  key={equipo.id}
                  className={`flex items-center gap-4 p-4 rounded-lg border-2 cursor-pointer transition relative ${
                    isSelected
                      ? "border-[var(--brand-primary)] bg-[var(--brand-primary)]/10"
                      : "border-gray-200 hover:border-gray-300 hover:bg-gray-50"
                  }`}
                >
                  {/* Badge de estado */}
                  {equipo.qrImpreso && (
                    <div className="absolute top-2 right-2">
                      <span className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-xs font-medium bg-green-100 text-green-800">
                        <CheckCircle2 className="w-3 h-3" />
                        Impreso
                      </span>
                    </div>
                  )}

                  <input
                    type="checkbox"
                    checked={isSelected}
                    onChange={() => toggleEquipo(equipo.id)}
                    className="w-5 h-5 text-[var(--brand-primary)] rounded focus:ring-[var(--brand-primary)]"
                  />
                  <div className="flex-1 grid grid-cols-1 sm:grid-cols-5 gap-2">
                    <div>
                      <p className="text-xs text-gray-500 font-medium">
                        Código QR
                      </p>
                      <p className="font-semibold">{equipo.codigoQR ?? "Sin QR"}</p>
                    </div>
                    <div>
                      <p className="text-xs text-gray-500 font-medium">Tipo</p>
                      <p className="text-sm">{tipoTxt}</p>
                    </div>
                    <div>
                      <p className="text-xs text-gray-500 font-medium">Marca</p>
                      <p className="text-sm">{equipo.marca?.nombre ?? "—"}</p>
                    </div>
                    <div>
                      <p className="text-xs text-gray-500 font-medium">
                        Modelo
                      </p>
                      <p className="text-sm">{equipo.modelo?.nombre ?? "—"}</p>
                      {equipo.qrImpreso && equipo.qrImpresoFecha && (
                        <p className="text-xs text-gray-500 mt-1">
                          {formatearFechaOGuion(equipo.qrImpresoFecha)}
                        </p>
                      )}
                    </div>
                    <div>
                      <p className="text-xs text-gray-500 font-medium">
                        Ubicación
                      </p>
                      {equipo.laboratorio ? (
                        <p className="text-sm text-blue-700 font-medium">
                          {equipo.laboratorio.nombre}
                        </p>
                      ) : equipo.aula ? (
                        <p className="text-sm text-purple-700 font-medium">
                          {equipo.aula.nombre}
                        </p>
                      ) : (
                        <p className="text-sm text-gray-400">Sin asignar</p>
                      )}
                    </div>
                  </div>
                  <QrCode
                    className={`w-8 h-8 ${
                      isSelected ? "text-[var(--brand-primary)]" : equipo.qrImpreso ? "text-green-500" : "text-gray-300"
                    }`}
                  />
                </label>
              );
            })}

            <Pagination
              currentPage={currentPage}
              totalPages={totalPages}
              onPageChange={setCurrentPage}
              totalItems={totalItems}
              itemsPerPage={itemsPerPage}
              className="pt-2 border-t border-gray-200"
            />
          </div>
        )}

        {modalLabOpen && (
          <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4">
            <div className="w-full max-w-md rounded-xl bg-white dark:bg-zinc-900 border border-gray-200 dark:border-zinc-700 shadow-lg">
              <div className="px-5 py-4 border-b border-gray-200 dark:border-zinc-700">
                <h3 className="text-lg font-semibold text-gray-900 dark:text-white">Descargar códigos por espacio</h3>
                <p className="text-sm text-gray-600 dark:text-gray-400">Elige un laboratorio y genera el PDF con todos sus equipos con QR.</p>
              </div>
              <div className="px-5 py-4 space-y-3">
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300">
                  Laboratorio
                </label>
                <select
                  value={laboratorioDescarga}
                  onChange={(e) => setLaboratorioDescarga(e.target.value)}
                  className="w-full rounded-lg border border-gray-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-3 py-2 text-sm text-gray-800 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)]"
                >
                  <option value="">Selecciona un laboratorio</option>
                  {labsConEquipos.map((lab) => (
                    <option key={lab.id} value={lab.id}>
                      {lab.nombre}
                    </option>
                  ))}
                </select>
              </div>
              <div className="px-5 py-4 flex items-center justify-end gap-2 border-t border-gray-200 dark:border-zinc-700">
                <button
                  onClick={() => {
                    setModalLabOpen(false);
                    setLaboratorioDescarga("");
                  }}
                  className="btn-secondary h-9 px-3 rounded-lg text-sm"
                >
                  Cancelar
                </button>
                <button
                  onClick={generarPDFPorLaboratorio}
                  disabled={!laboratorioDescarga || generatingByLab}
                  className="h-9 px-4 rounded-lg bg-[var(--theme-button-primary-bg)] text-[var(--theme-button-primary-text)] text-sm font-semibold hover:bg-[var(--theme-button-primary-hover-bg)] disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {generatingByLab ? "Generando..." : "Descargar"}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
