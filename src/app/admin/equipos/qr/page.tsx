"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Download, QrCode, Loader2, CheckCircle2, Clock } from "lucide-react";

type Equipo = {
  id: number;
  codigoQR: string | null;
  qrImpreso: boolean;
  qrImpresoFecha: string | null;
  tipo?: { nombre: string } | string;
  marca?: { nombre: string } | null;
  modelo?: { nombre: string } | null;
  estado: string;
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
            <button onClick={onClose} className="h-9 rounded-lg border px-3 text-sm hover:bg-gray-50">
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
  const [loading, setLoading] = useState(true);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [generatingPDF, setGeneratingPDF] = useState(false);
  const [filtro, setFiltro] = useState<"todos" | "pendientes" | "impresos">("todos");

  // Estados para modales
  const [modalOpen, setModalOpen] = useState(false);
  const [modalConfig, setModalConfig] = useState<{
    title: string;
    description?: React.ReactNode;
    variant?: "default" | "danger" | "success";
  }>({ title: "" });

  useEffect(() => {
    cargarEquipos();
  }, []);

  const cargarEquipos = async () => {
    setLoading(true);
    try {
      // Agregar timestamp para evitar cache del navegador
      const res = await fetch(`/api/equipos_api?_=${Date.now()}`, {
        cache: "no-store",
        headers: {
          'Cache-Control': 'no-cache',
        }
      });
      if (!res.ok) throw new Error(String(res.status));
      const data = (await res.json()) as Equipo[];
      // Filtrar solo equipos con codigoQR
      setEquipos(data.filter((e) => e.codigoQR));
    } catch (e) {
      console.error("Error al obtener equipos:", e);
      setEquipos([]);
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

  // Filtrar equipos según el estado de impresión
  const equiposFiltrados = equipos.filter((e) => {
    if (filtro === "pendientes") return !e.qrImpreso;
    if (filtro === "impresos") return e.qrImpreso;
    return true; // todos
  });

  const equiposPendientes = equipos.filter((e) => !e.qrImpreso).length;
  const equiposImpresos = equipos.filter((e) => e.qrImpreso).length;

  const showModal = (title: string, description?: React.ReactNode, variant: "default" | "danger" | "success" = "default") => {
    setModalConfig({ title, description, variant });
    setModalOpen(true);
  };

  const generarPDF = async () => {
    if (selectedIds.size === 0) {
      showModal("Selección vacía", "Por favor, selecciona al menos un equipo para generar el PDF.", "danger");
      return;
    }

    setGeneratingPDF(true);
    try {
      const res = await fetch("/api/equipos_api/generar-qr-pdf", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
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

        <button
          onClick={generarPDF}
          disabled={selectedIds.size === 0 || generatingPDF}
          className="inline-flex items-center justify-center gap-2 h-10 px-4 rounded-lg bg-red-600 hover:bg-red-700 text-white font-medium shadow disabled:opacity-50 disabled:cursor-not-allowed"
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
      </div>

      <div className="bg-white border rounded-xl p-5 shadow-sm">
        {/* Filtros */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-5 pb-4 border-b">
          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => setFiltro("todos")}
              className={`px-4 py-2 rounded-lg text-sm font-medium transition ${
                filtro === "todos"
                  ? "bg-red-600 text-white"
                  : "bg-gray-100 text-gray-700 hover:bg-gray-200"
              }`}
            >
              Todos ({equipos.length})
            </button>
            <button
              onClick={() => setFiltro("pendientes")}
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
              onClick={() => setFiltro("impresos")}
              className={`px-4 py-2 rounded-lg text-sm font-medium transition inline-flex items-center gap-2 ${
                filtro === "impresos"
                  ? "bg-green-600 text-white"
                  : "bg-gray-100 text-gray-700 hover:bg-gray-200"
              }`}
            >
              <CheckCircle2 className="w-4 h-4" />
              Impresos ({equiposImpresos})
            </button>
          </div>
          <button
            onClick={toggleAll}
            className="text-sm text-red-600 hover:text-red-700 font-medium"
          >
            {selectedIds.size === equiposFiltrados.length
              ? "Deseleccionar todos"
              : "Seleccionar todos"}
          </button>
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
        ) : equipos.length === 0 ? (
          <div className="text-center py-12">
            <QrCode className="w-12 h-12 mx-auto text-gray-300 mb-3" />
            <p className="text-gray-600">No hay equipos con código QR</p>
          </div>
        ) : (
          <div className="space-y-2">
            {equiposFiltrados.map((equipo) => {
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
                      ? "border-red-500 bg-red-50"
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
                    className="w-5 h-5 text-red-600 rounded focus:ring-red-500"
                  />
                  <div className="flex-1 grid grid-cols-1 sm:grid-cols-4 gap-2">
                    <div>
                      <p className="text-xs text-gray-500 font-medium">
                        Código QR
                      </p>
                      <p className="font-semibold">{equipo.codigoQR}</p>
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
                          {new Date(equipo.qrImpresoFecha).toLocaleDateString("es-ES", {
                            day: "2-digit",
                            month: "2-digit",
                            year: "numeric",
                          })}
                        </p>
                      )}
                    </div>
                  </div>
                  <QrCode
                    className={`w-8 h-8 ${
                      isSelected ? "text-red-600" : equipo.qrImpreso ? "text-green-500" : "text-gray-300"
                    }`}
                  />
                </label>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
