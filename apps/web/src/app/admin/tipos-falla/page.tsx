"use client";
import { apiFetch } from "@/lib/api/client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Plus, Edit2, Trash2, RefreshCcw, AlertTriangle, CheckCircle, XCircle } from "lucide-react";
import { SkeletonCard } from "@/components/ui/Skeleton";
import {
  TIPO_REPORTE_LABEL,
  TipoReporteBadge,
  type TipoReporte,
} from "@/components/ui/ClasificacionTicket";

/* ---------- tipos ---------- */
type TipoFalla = {
  id: number;
  nombre: string;
  descripcion?: string | null;
  activo: boolean;
  // RF039: a qué tipo de reporte aplica esta entrada del catálogo.
  tipoReporte: TipoReporte;
  _count?: {
    items: number;
  };
};

/* ---------- estilos ---------- */
const btnPrimary =
  "inline-flex items-center justify-center gap-2 h-9 px-3 rounded-lg bg-[var(--theme-button-primary-bg)] hover:bg-[var(--theme-button-primary-hover-bg)] text-[var(--theme-button-primary-text)] text-sm font-medium shadow";
const btnGhost =
  "btn-secondary inline-flex items-center justify-center gap-2 h-9 px-3 rounded-lg text-sm";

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
  return createPortal(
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
    </div>,
    document.body
  );
}

/* ================================================================== */

export default function TiposFallaPage() {
  const [tiposFalla, setTiposFalla] = useState<TipoFalla[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // Estados de modal de crear/editar
  const [modalOpen, setModalOpen] = useState(false);
  const [editando, setEditando] = useState<TipoFalla | null>(null);
  const [nombre, setNombre] = useState("");
  const [descripcion, setDescripcion] = useState("");
  const [tipoReporte, setTipoReporte] = useState<TipoReporte>("FALLA");

  // Modales de alerta y confirmación
  const [alertOpen, setAlertOpen] = useState(false);
  const [alertCfg, setAlertCfg] = useState<{ title: string; descr?: React.ReactNode; variant?: "default" | "danger" | "success" }>({ title: "" });

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmCfg, setConfirmCfg] = useState<{ title: string; descr?: React.ReactNode; onYes?: () => void; variant?: "danger" | "default" }>({
    title: "",
  });

  function showAlert(title: string, descr?: React.ReactNode, variant: "default" | "danger" | "success" = "default") {
    setAlertCfg({ title, descr, variant });
    setAlertOpen(true);
  }

  function askConfirm(
    title: string,
    descr: React.ReactNode,
    onYes: () => void,
    variant: "danger" | "default" = "default"
  ) {
    setConfirmCfg({ title, descr, onYes, variant });
    setConfirmOpen(true);
  }

  useEffect(() => {
    cargarTiposFalla();
  }, []);

  const cargarTiposFalla = async () => {
    setLoading(true);
    try {
      const res = await apiFetch("/api/admin/tipos-falla", { cache: "no-store" });
      if (!res.ok) throw new Error(String(res.status));
      const data = await res.json();
      setTiposFalla(data);
    } catch (e) {
      console.error("Error al obtener tipos de falla:", e);
      setTiposFalla([]);
    } finally {
      setLoading(false);
    }
  };

  const abrirModalCrear = () => {
    setEditando(null);
    setNombre("");
    setDescripcion("");
    setTipoReporte("FALLA");
    setModalOpen(true);
  };

  const abrirModalEditar = (tipo: TipoFalla) => {
    setEditando(tipo);
    setNombre(tipo.nombre);
    setDescripcion(tipo.descripcion || "");
    setTipoReporte("FALLA");
    setModalOpen(true);
  };

  const cerrarModal = () => {
    setModalOpen(false);
    setEditando(null);
    setNombre("");
    setDescripcion("");
    setTipoReporte("FALLA");
  };

  const guardarTipoFalla = async () => {
    if (!nombre.trim()) {
      showAlert("Nombre requerido", "Debes ingresar un nombre para el tipo de falla.", "danger");
      return;
    }

    setSaving(true);

    try {
      let res;
      if (editando) {
        // Actualizar
        res = await apiFetch(`/api/admin/tipos-falla/${editando.id}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            nombre: nombre.trim(),
            descripcion: descripcion.trim() || null,
            tipoReporte,
          }),
        });
      } else {
        // Crear
        res = await apiFetch("/api/admin/tipos-falla", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            nombre: nombre.trim(),
            descripcion: descripcion.trim() || null,
            tipoReporte,
          }),
        });
      }

      const data = await res.json();

      if (res.ok) {
        showAlert(
          editando ? "Tipo de falla actualizado" : "Tipo de falla creado",
          editando ? "Los cambios se guardaron correctamente." : "El tipo de falla se creó exitosamente.",
          "success"
        );
        cerrarModal();
        cargarTiposFalla();
      } else {
        showAlert("Error", data?.error || "No se pudo guardar el tipo de falla.", "danger");
      }
    } catch (e) {
      console.error("Error al guardar tipo de falla:", e);
      showAlert("Error", "Ocurrió un error al guardar. Intenta nuevamente.", "danger");
    } finally {
      setSaving(false);
    }
  };

  const toggleActivo = async (tipo: TipoFalla) => {
    try {
      const res = await apiFetch(`/api/admin/tipos-falla/${tipo.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ activo: !tipo.activo }),
      });

      if (res.ok) {
        cargarTiposFalla();
      } else {
        const data = await res.json();
        showAlert("Error", data?.error || "No se pudo cambiar el estado.", "danger");
      }
    } catch (e) {
      console.error("Error al cambiar estado:", e);
      showAlert("Error", "Ocurrió un error. Intenta nuevamente.", "danger");
    }
  };

  const eliminarTipoFalla = async (tipo: TipoFalla) => {
    if (tipo._count && tipo._count.items > 0) {
      showAlert(
        "No se puede eliminar",
        `Este tipo de falla tiene ${tipo._count.items} ticket(s) asociado(s). Desactívalo en su lugar.`,
        "danger"
      );
      return;
    }

    askConfirm(
      "Eliminar tipo de falla",
      <p className="text-sm">
        ¿Estás seguro de que deseas eliminar el tipo de falla <b>{tipo.nombre}</b>?
        <br />
        Esta acción no se puede deshacer.
      </p>,
      async () => {
        setConfirmOpen(false);
        try {
          const res = await apiFetch(`/api/admin/tipos-falla/${tipo.id}`, {
            method: "DELETE",
          });

          const data = await res.json();

          if (res.ok) {
            showAlert("Tipo de falla eliminado", "El tipo de falla se eliminó exitosamente.", "success");
            cargarTiposFalla();
          } else {
            showAlert("Error al eliminar", data?.error || "No se pudo eliminar el tipo de falla.", "danger");
          }
        } catch (e) {
          console.error("Error al eliminar tipo de falla:", e);
          showAlert("Error", "Ocurrió un error al eliminar. Intenta nuevamente.", "danger");
        }
      },
      "danger"
    );
  };

  return (
    <div className="p-6 lg:pl-4 space-y-6">
      {/* Modales */}
      <Modal
        open={alertOpen}
        title={alertCfg.title}
        description={alertCfg.descr}
        confirmText="Entendido"
        variant={alertCfg.variant ?? "default"}
        onClose={() => setAlertOpen(false)}
      />
      <Modal
        open={confirmOpen}
        title={confirmCfg.title}
        description={confirmCfg.descr}
        confirmText="Sí, continuar"
        cancelText="Cancelar"
        variant={confirmCfg.variant ?? "default"}
        onClose={() => setConfirmOpen(false)}
        onConfirm={confirmCfg.onYes}
      />

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <h1 className="text-2xl font-semibold">Tipos de Falla</h1>
        <div className="flex gap-2">
          <button onClick={cargarTiposFalla} className={`${btnGhost} disabled:opacity-50`} disabled={loading}>
            <RefreshCcw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
            <span className="hidden sm:inline">{loading ? "Actualizando..." : "Actualizar"}</span>
          </button>
          <button onClick={abrirModalCrear} className={btnPrimary}>
            <Plus className="w-4 h-4" />
            Nuevo Tipo de Falla
          </button>
        </div>
      </div>

      {/* Lista de tipos de falla */}
      <section className="bg-white border rounded-xl p-5 shadow-sm">
        {loading ? (
          <div className="space-y-3" aria-busy="true" aria-label="Cargando tipos de falla">
            <SkeletonCard className="h-24" />
            <SkeletonCard className="h-24" />
            <SkeletonCard className="h-24" />
          </div>
        ) : tiposFalla.length === 0 ? (
          <div className="text-center py-8 text-gray-500 text-sm">
            No hay tipos de falla registrados.
          </div>
        ) : (
          <div className="space-y-3">
            {tiposFalla.map((tipo) => (
              <div
                key={tipo.id}
                className={`p-4 border rounded-lg transition ${
                  tipo.activo ? "bg-white border-gray-200" : "bg-gray-50 border-gray-300 opacity-70"
                }`}
              >
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <div className="flex-1">
                    <div className="flex items-center gap-2 mb-1">
                      <h3 className="text-base font-semibold text-gray-900">{tipo.nombre}</h3>
                      <TipoReporteBadge tipo={tipo.tipoReporte} />
                      <span title={tipo.activo ? "Activo" : "Inactivo"}>
                        {tipo.activo ? (
                          <CheckCircle className="w-4 h-4 text-green-600" />
                        ) : (
                          <XCircle className="w-4 h-4 text-gray-400" />
                        )}
                      </span>
                    </div>
                    {tipo.descripcion && (
                      <p className="text-sm text-gray-600">{tipo.descripcion}</p>
                    )}
                    {tipo._count && tipo._count.items > 0 && (
                      <p className="text-xs text-gray-500 mt-1">
                        {tipo._count.items} ticket(s) asociado(s)
                      </p>
                    )}
                  </div>

                  <div className="flex gap-2">
                    <button
                      onClick={() => toggleActivo(tipo)}
                      className={`px-3 py-1.5 text-xs rounded-lg font-medium transition ${
                        tipo.activo
                          ? "bg-gray-100 hover:bg-gray-200 text-gray-700"
                          : "bg-green-100 hover:bg-green-200 text-green-700"
                      }`}
                    >
                      {tipo.activo ? "Desactivar" : "Activar"}
                    </button>
                    <button
                      onClick={() => abrirModalEditar(tipo)}
                      className="text-blue-600 hover:text-blue-800 text-sm font-medium inline-flex items-center gap-1"
                    >
                      <Edit2 className="w-4 h-4" />
                      Editar
                    </button>
                    <button
                      onClick={() => eliminarTipoFalla(tipo)}
                      className="text-red-600 hover:text-red-800 text-sm font-medium inline-flex items-center gap-1"
                    >
                      <Trash2 className="w-4 h-4" />
                      Eliminar
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Modal de crear/editar */}
      {modalOpen && createPortal(
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4">
          <div className="w-full max-w-lg rounded-xl bg-white shadow-lg">
            <div className="border-b px-5 py-4">
              <h3 className="text-lg font-semibold">
                {editando ? "Editar Tipo de Falla" : "Nuevo Tipo de Falla"}
              </h3>
            </div>

            <div className="px-5 py-4 space-y-4">
              {/* Nombre */}
              <div>
                <label className="block text-sm font-medium mb-2 text-gray-700">
                  Nombre <span className="text-red-600">*</span>
                </label>
                <input
                  type="text"
                  value={nombre}
                  onChange={(e) => setNombre(e.target.value)}
                  placeholder="Ej: Hardware, Software, Red..."
                  className="w-full border border-gray-300 p-2.5 rounded-lg focus:ring-2 focus:ring-[var(--brand-primary)] focus:border-[var(--brand-primary)]"
                  maxLength={50}
                />
              </div>

              {/* Tipo de reporte al que aplica (RF039) */}
              <div>
                <label className="block text-sm font-medium mb-2 text-gray-700">
                  Aplica a <span className="text-red-600">*</span>
                </label>
                <select
                  value={tipoReporte}
                  onChange={(e) => setTipoReporte(e.target.value as TipoReporte)}
                  className="w-full border border-gray-300 p-2.5 rounded-lg focus:ring-2 focus:ring-[var(--brand-primary)] focus:border-[var(--brand-primary)]"
                >
                  <option value="FALLA">Reportes de {TIPO_REPORTE_LABEL.FALLA}</option>
                </select>
                <p className="mt-1.5 text-xs text-gray-500">
                  Determina en qué formulario aparece esta opción cuando el docente crea el reporte.
                </p>
              </div>

              {/* Descripción */}
              <div>
                <label className="block text-sm font-medium mb-2 text-gray-700">
                  Descripción (opcional)
                </label>
                <textarea
                  value={descripcion}
                  onChange={(e) => setDescripcion(e.target.value)}
                  placeholder="Descripción del tipo de falla..."
                  rows={3}
                  className="w-full border border-gray-300 p-2.5 rounded-lg focus:ring-2 focus:ring-[var(--brand-primary)] focus:border-[var(--brand-primary)] resize-none"
                  maxLength={200}
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 px-5 py-4 border-t">
              <button
                onClick={cerrarModal}
                className="btn-secondary h-9 rounded-lg px-4 text-sm"
                disabled={saving}
              >
                Cancelar
              </button>
              <button
                onClick={guardarTipoFalla}
                className="h-9 rounded-lg px-4 text-sm text-[var(--theme-button-primary-text)] bg-[var(--theme-button-primary-bg)] hover:bg-[var(--theme-button-primary-hover-bg)] disabled:opacity-50 disabled:cursor-not-allowed"
                disabled={saving || !nombre.trim()}
              >
                {saving ? "Guardando..." : editando ? "Guardar Cambios" : "Crear"}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
