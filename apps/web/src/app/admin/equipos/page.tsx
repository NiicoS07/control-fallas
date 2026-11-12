"use client";
import { etiquetaEstado } from "@/lib/estados/presentacion";
import { apiFetch } from "@/lib/api/client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { createPortal } from "react-dom";
import { Settings2, Trash2, RefreshCcw, Package, Hash, Tag, Cpu, Activity, GraduationCap, Edit2, TrendingUp, QrCode, X, Info, Zap, CheckCircle2, AlertCircle } from "lucide-react";
import { Pagination, usePagination } from "@/app/components/Pagination";

/* ---------- rutas ---------- */
const RUTA_GESTION_CATALOGO = "/admin/equipos/catalogo";
const RUTA_DADOS_BAJA = "/admin/equipos/baja";
const RUTA_QR_EQUIPOS = "/admin/equipos/qr";

/* ---------- tipos front ---------- */
type Tipo = {
  id: number;
  nombre: string;
  allowLaboratorio: boolean;
  allowAula: boolean;
  allowSinUbicacion: boolean;
  allowRolDocente: boolean;
  maxPorLaboratorio?: number | null;
  maxPorAula?: number | null;
};
type Marca = { id: number; nombre: string };
type Modelo = { id: number; nombre: string };

type EquipoListado = {
  id: number;
  codigoQR?: string | null;
  tipo?: { nombre: string } | string;
  marca?: { nombre: string } | null;
  modelo?: { nombre: string } | null;
  estadoOperativo: string;
  estadoTecnico: string;
  descripcion?: string | null;
  rol?: string | null;
};

const ESTADOS_OPERATIVOS = ["ACTIVO", "INACTIVO"] as const;
const ESTADOS_TECNICOS = ["OK", "FALLA_REPORTADA", "EN_REPARACION", "REPARADO"] as const;

/* ---------- estilos ---------- */
const btnPrimary =
  "inline-flex items-center justify-center gap-2 h-9 px-3 rounded-lg bg-[var(--theme-button-primary-bg)] hover:bg-[var(--theme-button-primary-hover-bg)] text-[var(--theme-button-primary-text)] text-sm font-medium shadow transition-colors";
const btnSecondary =
  "btn-secondary inline-flex items-center justify-center gap-2 h-9 px-3 rounded-lg text-sm font-medium transition-colors";

function Portal({ children }: { children: React.ReactNode }) {
  if (typeof document === "undefined") return null;
  return createPortal(<>{children}</>, document.body);
}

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
    <Portal>
      <div
        className="fixed inset-0 z-[60] grid place-items-center bg-black/40 p-4"
        onClick={onClose}
        role="dialog"
        aria-modal="true"
      >
        <div
          className="w-full max-w-md rounded-xl bg-white dark:bg-zinc-900 border border-gray-200 dark:border-zinc-700 shadow-lg"
          onClick={(event) => event.stopPropagation()}
        >
          <div className="border-b border-gray-200 dark:border-zinc-700 px-5 py-4">
            <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100">{title}</h3>
          </div>
          <div className="px-5 py-4 text-sm text-gray-700 dark:text-gray-300">{description}</div>
          <div className="flex items-center justify-end gap-2 px-5 py-4 border-t border-gray-200 dark:border-zinc-700">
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
    </Portal>
  );
}

/* ---------- Skeleton Loader ---------- */
function TableSkeleton() {
  return (
    <div className="animate-pulse space-y-3">
      {[...Array(5)].map((_, i) => (
        <div key={i} className="flex gap-4 p-4 bg-gray-50 dark:bg-zinc-800/50 rounded-lg">
          <div className="h-4 bg-gray-200 dark:bg-zinc-700 rounded w-24"></div>
          <div className="h-4 bg-gray-200 dark:bg-zinc-700 rounded w-32"></div>
          <div className="h-4 bg-gray-200 dark:bg-zinc-700 rounded w-28"></div>
          <div className="h-4 bg-gray-200 dark:bg-zinc-700 rounded w-20"></div>
          <div className="flex-1"></div>
          <div className="h-4 bg-gray-200 dark:bg-zinc-700 rounded w-16"></div>
        </div>
      ))}
    </div>
  );
}

/* ================================================================== */

export default function GestionEquiposPage() {
  /* --------- list --------- */
  const [equipos, setEquipos] = useState<EquipoListado[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [initialLoadDone, setInitialLoadDone] = useState(false);

  // Estado de loading para dar de baja
  const [givingDownId, setGivingDownId] = useState<number | null>(null);

  // Estados para edición
  const [editando, setEditando] = useState<EquipoListado | null>(null);
  const [editEstadoOperativo, setEditEstadoOperativo] = useState<string>("");
  const [editEstadoTecnico, setEditEstadoTecnico] = useState<string>("");
  const [editRol, setEditRol] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  /* --------- catálogo --------- */
  const [tipos, setTipos] = useState<Tipo[]>([]);
  const [tipoId, setTipoId] = useState<number | null>(null);
  const [marcas, setMarcas] = useState<Marca[]>([]);
  const [marcaId, setMarcaId] = useState<number | null>(null);
  const [modelos, setModelos] = useState<Modelo[]>([]);
  const [modeloId, setModeloId] = useState<number | null>(null);

  /* --------- payload lote --------- */
  const [cantidad, setCantidad] = useState<number>(1);
  const [rolDocente, setRolDocente] = useState<boolean>(false);
  const [loadingLote, setLoadingLote] = useState(false);

  /* --------- filtros listado --------- */
  const [q, setQ] = useState("");
  const [fTipoNombre, setFTipoNombre] = useState<string>("");
  const [fEstadoOperativo, setFEstadoOperativo] = useState<string>("");
  const [fEstadoTecnico, setFEstadoTecnico] = useState<string>("");
  const [fRol, setFRol] = useState<string>("");

  /* --------- modales --------- */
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

  /* ============= efectos ============= */
  useEffect(() => {
    cargarEquipos();
    cargarTipos();
  }, []);

  const cargarEquipos = async () => {
    setLoadingList(true);
    try {
      const res = await apiFetch("/api/equipos_api", {
        cache: initialLoadDone ? "no-store" : "default" // Primera carga usa cache si existe
      });
      if (!res.ok) throw new Error(String(res.status));
      const data = (await res.json()) as EquipoListado[];
      setEquipos(data);
      setInitialLoadDone(true);
    } catch (e) {
      console.error("Error al obtener equipos:", e);
      setEquipos([]);
    } finally {
      setLoadingList(false);
    }
  };

  async function cargarTipos() {
    try {
      const arr = await apiFetch("/api/catalogo/tipos").then((r) => r.json());
      setTipos(arr);
      if (arr.length && !tipoId) setTipoId(arr[0].id);
    } catch {
      setTipos([]);
    }
  }

  // marcas por tipoId
  useEffect(() => {
    setMarcaId(null);
    setModeloId(null);
    setModelos([]);
    if (!tipoId) {
      setMarcas([]);
      return;
    }
    apiFetch(`/api/catalogo/marcas?tipoId=${tipoId}`)
      .then((r) => r.json())
      .then((arr) => (Array.isArray(arr) ? setMarcas(arr) : setMarcas([])))
      .catch(() => setMarcas([]));
  }, [tipoId]);

  // modelos por marcaId + tipoId
  useEffect(() => {
    if (!marcaId || !tipoId) {
      setModelos([]);
      setModeloId(null);
      return;
    }
    apiFetch(`/api/catalogo/modelos?marcaId=${marcaId}&tipoId=${tipoId}`)
      .then((r) => r.json())
      .then((arr) => (Array.isArray(arr) ? setModelos(arr) : setModelos([])))
      .catch(() => setModelos([]));
  }, [marcaId, tipoId]);

  /* --------- permisos del tipo --------- */
  const currentTipo = tipos.find((t) => t.id === tipoId);
  const allowDocente = !!currentTipo?.allowRolDocente;

  useEffect(() => {
    if (!allowDocente) setRolDocente(false);
  }, [tipoId, allowDocente]);

  /* --------- registrar lote --------- */
  const registrarLote = async () => {
    if (!tipoId) {
      showAlert("Falta tipo", "Selecciona un tipo de equipo.", "danger");
      return;
    }

    if (!marcaId) {
      showAlert("Falta marca", "Selecciona una marca para el equipo.", "danger");
      return;
    }

    if (!modeloId) {
      showAlert("Falta modelo", "Selecciona un modelo para el equipo.", "danger");
      return;
    }

    if (cantidad < 1 || cantidad > 33) {
      showAlert("Cantidad inválida", "La cantidad debe ser entre 1 y 33 equipos.", "danger");
      return;
    }

    if (!Number.isInteger(cantidad)) {
      showAlert("Cantidad inválida", "La cantidad debe ser un número entero.", "danger");
      return;
    }

    setLoadingLote(true);

    const tipoSel = tipos.find((t) => t.id === tipoId);
    const marcaSel = marcas.find((m) => m.id === marcaId);
    const modeloSel = modelos.find((m) => m.id === modeloId);

    const body: any = {
      tipoId,
      marcaId: marcaId ?? undefined,
      modeloId: modeloId ?? undefined,
      tipoNombre: tipoSel?.nombre,
      marca: marcaSel?.nombre,
      modelo: modeloSel?.nombre,
      cantidad,
      estadoOperativo: "INACTIVO",
      estadoTecnico: "OK",
      generarQR: true,
      ubicacion: {},
    };

    if (allowDocente && rolDocente) body.rolDocente = true;

    const res = await apiFetch("/api/equipos_api/lote", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });

    const data = await res.json().catch(() => ({}));

    if (res.ok) {
      showAlert("Lote registrado", `Se registraron ${cantidad} equipos correctamente.`, "success");
      await cargarEquipos();
      setModeloId(null);
    } else {
      showAlert("No se pudo registrar", data?.error || "Intenta de nuevo.", "danger");
    }
    setLoadingLote(false);
  };

  /* --------- abrir modal de edición --------- */
  const abrirEdicion = (equipo: EquipoListado) => {
    setEditando(equipo);
    setEditEstadoOperativo(equipo.estadoOperativo);
    setEditEstadoTecnico(equipo.estadoTecnico);
    setEditRol(equipo.rol || null);
  };

  /* --------- guardar edición --------- */
  const guardarEdicion = async () => {
    if (!editando) return;

    const tipoEquipo = tipos.find((t) => {
      const tipoTxt = typeof editando.tipo === "string" ? editando.tipo : editando.tipo?.nombre ?? "";
      return t.nombre === tipoTxt;
    });

    const allowDocente = !!tipoEquipo?.allowRolDocente;

    if (editRol && !allowDocente) {
      showAlert("Rol no permitido", "Este tipo de equipo no admite rol DOCENTE.", "danger");
      return;
    }

    setSaving(true);
    try {
      const body: any = {
        estadoOperativo: editEstadoOperativo,
        estadoTecnico: editEstadoTecnico,
        rol: editRol || null,
      };

      const res = await apiFetch(`/api/equipos_api/${editando.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });

      if (res.ok) {
        showAlert("Equipo actualizado", "Los cambios se guardaron correctamente.", "success");
        setEditando(null);
        cargarEquipos();
      } else {
        const e = await res.json().catch(() => ({}));
        showAlert("Error al actualizar", e?.error || "Intenta nuevamente.", "danger");
      }
    } finally {
      setSaving(false);
    }
  };

  /* --------- dar de baja --------- */
  const darDeBaja = async (id: number) => {
    askConfirm(
      "Dar de baja equipo",
      <p className="text-sm">
        El equipo pasará al estado <b>dado de baja</b> y desaparecerá de este listado.
        <br />
        Si estaba asignado a un espacio, será removido automáticamente.
      </p>,
      async () => {
        setConfirmOpen(false);
        setGivingDownId(id);
        try {
          const res = await apiFetch(`/api/equipos_api/${id}`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              estadoOperativo: "DADO_BAJA",
              laboratorioId: null,
              aulaId: null,
            }),
          });
          if (res.ok) {
            showAlert("Equipo dado de baja", "Se actualizó el estado correctamente.", "success");
            cargarEquipos();
          } else {
            const e = await res.json().catch(() => ({}));
            showAlert("Error al dar de baja", e?.error || "Intenta nuevamente.", "danger");
          }
        } finally {
          setGivingDownId(null);
        }
      },
      "danger"
    );
  };

  /* ========================== filtros - computado ========================== */
  const equiposFiltrados = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return equipos.filter((e) => {
      const tipoTxt = typeof e.tipo === "string" ? e.tipo : e.tipo?.nombre ?? "";
      const marcaTxt = e.marca?.nombre ?? "";
      const modeloTxt = e.modelo?.nombre ?? "";
      const rolTxt = e.rol ?? "";
      const codigo = e.codigoQR ?? "";

      if (fTipoNombre && tipoTxt !== fTipoNombre) return false;
      if (fEstadoOperativo && e.estadoOperativo !== fEstadoOperativo) return false;
      if (fEstadoTecnico && e.estadoTecnico !== fEstadoTecnico) return false;
      if (fRol && (fRol === "null" ? !!rolTxt : rolTxt !== fRol)) return false;

      if (!needle) return true;
      return [tipoTxt, marcaTxt, modeloTxt, rolTxt, e.estadoOperativo, e.estadoTecnico, codigo].join(" ").toLowerCase().includes(needle);
    });
  }, [equipos, q, fTipoNombre, fEstadoOperativo, fEstadoTecnico, fRol]);

  // Paginación
  const {
    currentPage,
    setCurrentPage,
    totalPages,
    paginatedItems: equiposPaginados,
    resetPage,
    itemsPerPage,
    totalItems,
  } = usePagination(equiposFiltrados, 20);

  // Resetear página cuando cambien los filtros
  useEffect(() => {
    resetPage();
  }, [q, fTipoNombre, fEstadoOperativo, fEstadoTecnico, fRol, resetPage]);

  const limpiarFiltros = () => {
    setQ("");
    setFTipoNombre("");
    setFEstadoOperativo("");
    setFEstadoTecnico("");
    setFRol("");
  };

  const hayFiltrosActivos = q || fTipoNombre || fEstadoOperativo || fEstadoTecnico || fRol;

  /* ========================== UI ========================== */
  const docenteLabel = cantidad > 1 ? "Marcar el primero como DOCENTE" : "Marcar como DOCENTE";

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-zinc-900 p-4 md:p-6 space-y-6">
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
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Gestión de Equipos</h1>
          <p className="text-sm text-gray-600 dark:text-gray-400 mt-1">Registra y administra el inventario de equipos</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href={RUTA_QR_EQUIPOS} className={btnPrimary}>
            <QrCode className="w-4 h-4" />
            <span className="hidden sm:inline">Códigos QR</span>
          </Link>
          <Link href={RUTA_GESTION_CATALOGO} className={btnPrimary}>
            <Settings2 className="w-4 h-4" />
            <span className="hidden sm:inline">Catálogo</span>
          </Link>
          <Link href={RUTA_DADOS_BAJA} className={btnSecondary}>
            <Trash2 className="w-4 h-4" />
            <span className="hidden sm:inline">Dados de baja</span>
          </Link>
        </div>
      </div>

      {/* Registro de Equipos + Panel Info */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Formulario de Registro */}
        <section className="bg-white dark:bg-zinc-800 border border-gray-200 dark:border-zinc-700 rounded-xl p-6 shadow-sm">
          <div className="flex items-center gap-2 mb-5">
            <Package className="w-5 h-5 text-[var(--brand-primary)]" />
            <h2 className="text-lg font-semibold text-gray-900 dark:text-white">Registrar equipos</h2>
          </div>

          <div className="space-y-4">
            {/* Tipo */}
            <div>
              <label className="flex items-center gap-2 text-sm font-medium mb-2 text-gray-700 dark:text-gray-300">
                <Cpu className="w-4 h-4 text-gray-500" />
                Tipo de equipo
              </label>
              <select
                className="w-full border border-gray-300 dark:border-zinc-600 bg-white dark:bg-zinc-900 text-gray-900 dark:text-white p-2.5 rounded-lg focus:ring-2 focus:ring-[var(--brand-primary)] focus:border-[var(--brand-primary)]"
                value={tipoId ?? ""}
                onChange={(e) => setTipoId(e.target.value ? Number(e.target.value) : null)}
              >
                {tipos.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.nombre}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-4">
              {/* Marca */}
              <div>
                <label className="flex items-center gap-2 text-sm font-medium mb-2 text-gray-700 dark:text-gray-300">
                  <Tag className="w-4 h-4 text-gray-500" />
                  Marca
                </label>
                <select
                  className="w-full border border-gray-300 dark:border-zinc-600 bg-white dark:bg-zinc-900 text-gray-900 dark:text-white p-2.5 rounded-lg focus:ring-2 focus:ring-[var(--brand-primary)] focus:border-[var(--brand-primary)] disabled:opacity-50 disabled:cursor-not-allowed"
                  value={marcaId ?? ""}
                  onChange={(e) => setMarcaId(e.target.value ? Number(e.target.value) : null)}
                  disabled={!tipoId}
                >
                  <option value="">(sin marca)</option>
                  {marcas.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.nombre}
                    </option>
                  ))}
                </select>
              </div>

              {/* Modelo */}
              <div>
                <label className="flex items-center gap-2 text-sm font-medium mb-2 text-gray-700 dark:text-gray-300">
                  <Tag className="w-4 h-4 text-gray-500" />
                  Modelo
                </label>
                <select
                  className="w-full border border-gray-300 dark:border-zinc-600 bg-white dark:bg-zinc-900 text-gray-900 dark:text-white p-2.5 rounded-lg focus:ring-2 focus:ring-[var(--brand-primary)] focus:border-[var(--brand-primary)] disabled:opacity-50 disabled:cursor-not-allowed"
                  value={modeloId ?? ""}
                  onChange={(e) => setModeloId(e.target.value ? Number(e.target.value) : null)}
                  disabled={!marcaId}
                >
                  <option value="">(sin modelo)</option>
                  {modelos.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.nombre}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Cantidad */}
            <div>
              <label className="flex items-center gap-2 text-sm font-medium mb-2 text-gray-700 dark:text-gray-300">
                <Hash className="w-4 h-4 text-gray-500" />
                Cantidad (máx. 33)
              </label>
              <input
                type="number"
                min={1}
                max={33}
                className="w-full border border-gray-300 dark:border-zinc-600 bg-white dark:bg-zinc-900 text-gray-900 dark:text-white p-2.5 rounded-lg focus:ring-2 focus:ring-[var(--brand-primary)] focus:border-[var(--brand-primary)]"
                value={cantidad}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  if (val >= 1 && val <= 33) setCantidad(val);
                }}
                onBlur={(e) => {
                  const val = Number(e.target.value);
                  if (val < 1) setCantidad(1);
                  if (val > 33) setCantidad(33);
                }}
              />
              <div className="flex flex-wrap gap-2 mt-2">
                {[1, 5, 10, 20, 33].map((n) => (
                  <button
                    key={n}
                    className="px-3 py-1 text-xs border border-gray-300 dark:border-zinc-600 rounded-lg hover:bg-gray-50 dark:hover:bg-zinc-700 hover:border-red-500 dark:hover:border-red-500 transition"
                    onClick={() => setCantidad(n)}
                  >
                    {n}
                  </button>
                ))}
              </div>
            </div>

            {/* Rol DOCENTE */}
            {allowDocente && (
              <div>
                <label className="flex items-center gap-2 text-sm font-medium mb-2 text-gray-700 dark:text-gray-300">
                  <GraduationCap className="w-4 h-4 text-gray-500" />
                  Rol del equipo
                </label>
                <label className="flex items-center gap-2 p-3 border border-gray-300 dark:border-zinc-600 rounded-lg cursor-pointer hover:bg-gray-50 dark:hover:bg-zinc-700/50 transition">
                  <input
                    type="checkbox"
                    checked={rolDocente}
                    onChange={(e) => setRolDocente(e.target.checked)}
                    className="w-4 h-4 text-[var(--brand-primary)] rounded focus:ring-[var(--brand-primary)]"
                  />
                  <span className="text-sm text-gray-700 dark:text-gray-300">{docenteLabel}</span>
                </label>
              </div>
            )}
          </div>

          <div className="flex justify-end mt-6 pt-4 border-t border-gray-200 dark:border-zinc-700">
            <button
              disabled={loadingLote || !tipoId || !marcaId || !modeloId}
              onClick={registrarLote}
              className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-lg bg-[var(--theme-button-primary-bg)] hover:bg-[var(--theme-button-primary-hover-bg)] text-[var(--theme-button-primary-text)] font-medium shadow-md hover:shadow-lg transition disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <TrendingUp className="w-4 h-4" />
              {loadingLote ? "Registrando..." : "Registrar lote"}
            </button>
          </div>
        </section>

        {/* Panel Informativo */}
        <section className="bg-gradient-to-br from-blue-50 to-indigo-50 dark:from-blue-950/30 dark:to-indigo-950/30 border border-blue-200 dark:border-blue-800 rounded-xl p-6 shadow-sm">
          <div className="flex items-center gap-2 mb-4">
            <Info className="w-5 h-5 text-blue-600 dark:text-blue-400" />
            <h3 className="text-lg font-semibold text-gray-900 dark:text-white">Guía Rápida</h3>
          </div>

          <div className="space-y-4">
            {/* Flujo de trabajo */}
            <div className="bg-white/60 dark:bg-zinc-900/40 rounded-lg p-4 border border-blue-200 dark:border-blue-800">
              <h4 className="text-sm font-semibold text-gray-900 dark:text-white mb-3 flex items-center gap-2">
                <Zap className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                Flujo de Trabajo
              </h4>
              <ol className="space-y-2 text-sm text-gray-700 dark:text-gray-300">
                <li className="flex gap-2">
                  <span className="flex-shrink-0 w-5 h-5 rounded-full bg-blue-100 dark:bg-blue-900 text-blue-600 dark:text-blue-400 flex items-center justify-center text-xs font-bold">1</span>
                  <span>Los equipos se registran como <strong>INACTIVOS</strong> sin ubicación</span>
                </li>
                <li className="flex gap-2">
                  <span className="flex-shrink-0 w-5 h-5 rounded-full bg-blue-100 dark:bg-blue-900 text-blue-600 dark:text-blue-400 flex items-center justify-center text-xs font-bold">2</span>
                  <span>Asígnalos al layout del laboratorio mediante drag &amp; drop</span>
                </li>
                <li className="flex gap-2">
                  <span className="flex-shrink-0 w-5 h-5 rounded-full bg-blue-100 dark:bg-blue-900 text-blue-600 dark:text-blue-400 flex items-center justify-center text-xs font-bold">3</span>
                  <span>Al colocarlos, automáticamente pasan a <strong>ACTIVOS</strong></span>
                </li>
              </ol>
            </div>

            {/* Estados */}
            <div className="bg-white/60 dark:bg-zinc-900/40 rounded-lg p-4 border border-blue-200 dark:border-blue-800">
              <h4 className="text-sm font-semibold text-gray-900 dark:text-white mb-3 flex items-center gap-2">
                <Activity className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                Estados del Equipo
              </h4>
              <div className="space-y-2 text-sm">
                <div className="flex items-center gap-2">
                  <div className="w-2 h-2 rounded-full bg-gray-400"></div>
                  <span className="text-gray-700 dark:text-gray-300"><strong>INACTIVO:</strong> Registrado, sin ubicación</span>
                </div>
                <div className="flex items-center gap-2">
                  <div className="w-2 h-2 rounded-full bg-green-500"></div>
                  <span className="text-gray-700 dark:text-gray-300"><strong>ACTIVO:</strong> Asignado a un laboratorio</span>
                </div>
                <div className="flex items-center gap-2">
                  <div className="w-2 h-2 rounded-full bg-red-500"></div>
                  <span className="text-gray-700 dark:text-gray-300"><strong>DADO_BAJA:</strong> Fuera de servicio</span>
                </div>
              </div>
            </div>

            {/* Tips */}
            <div className="bg-white/60 dark:bg-zinc-900/40 rounded-lg p-4 border border-blue-200 dark:border-blue-800">
              <h4 className="text-sm font-semibold text-gray-900 dark:text-white mb-3 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                Consejos
              </h4>
              <ul className="space-y-1.5 text-sm text-gray-700 dark:text-gray-300">
                <li className="flex items-start gap-2">
                  <span className="text-blue-600 dark:text-blue-400 mt-0.5">•</span>
                  <span>Usa el buscador de <strong>Códigos QR</strong> para imprimirlos en lote</span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="text-blue-600 dark:text-blue-400 mt-0.5">•</span>
                  <span>El <strong>Catálogo</strong> permite agregar nuevos tipos, marcas y modelos</span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="text-blue-600 dark:text-blue-400 mt-0.5">•</span>
                  <span>Los equipos <strong>DOCENTE</strong> son para uso exclusivo de profesores</span>
                </li>
              </ul>
            </div>
          </div>
        </section>
      </div>

      {/* Tabla de Equipos */}
      <section className="bg-white dark:bg-zinc-800 border border-gray-200 dark:border-zinc-700 rounded-xl shadow-sm overflow-hidden">
        {/* Header */}
        <div className="p-5 border-b border-gray-200 dark:border-zinc-700">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-lg font-semibold text-gray-900 dark:text-white">Equipos Registrados</h2>
              <p className="text-sm text-gray-600 dark:text-gray-400 mt-0.5">
                {equiposFiltrados.length} de {equipos.length} equipos
              </p>
            </div>
            <button
              onClick={cargarEquipos}
              className={`${btnSecondary} disabled:opacity-50 disabled:cursor-not-allowed`}
              disabled={loadingList}
            >
              <RefreshCcw className={`w-4 h-4 ${loadingList ? "animate-spin" : ""}`} />
              <span className="hidden sm:inline">{loadingList ? "Actualizando..." : "Actualizar"}</span>
            </button>
          </div>

          {/* Búsqueda */}
          <div className="mb-4">
            <input
              className="w-full border border-gray-300 dark:border-zinc-600 bg-white dark:bg-zinc-900 text-gray-900 dark:text-white p-2.5 rounded-lg focus:ring-2 focus:ring-[var(--brand-primary)] focus:border-[var(--brand-primary)]"
              placeholder="Buscar por código QR, tipo, marca, modelo..."
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </div>

          {/* Filtros inline */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <select
                className="w-full border border-gray-300 dark:border-zinc-600 bg-white dark:bg-zinc-900 text-gray-900 dark:text-white p-2 rounded-lg text-sm focus:ring-2 focus:ring-[var(--brand-primary)]"
                value={fTipoNombre}
                onChange={(e) => setFTipoNombre(e.target.value)}
              >
                <option value="">Todos los tipos</option>
                {tipos.map((t) => (
                  <option key={t.id} value={t.nombre}>{t.nombre}</option>
                ))}
              </select>
            </div>

            <div>
              <select
                className="w-full border border-gray-300 dark:border-zinc-600 bg-white dark:bg-zinc-900 text-gray-900 dark:text-white p-2 rounded-lg text-sm focus:ring-2 focus:ring-[var(--brand-primary)]"
                value={fEstadoOperativo}
                onChange={(e) => setFEstadoOperativo(e.target.value)}
              >
                <option value="">Todos los estados op.</option>
                {ESTADOS_OPERATIVOS.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </div>

            <div>
              <select
                className="w-full border border-gray-300 dark:border-zinc-600 bg-white dark:bg-zinc-900 text-gray-900 dark:text-white p-2 rounded-lg text-sm focus:ring-2 focus:ring-[var(--brand-primary)]"
                value={fEstadoTecnico}
                onChange={(e) => setFEstadoTecnico(e.target.value)}
              >
                <option value="">Todos los estados téc.</option>
                {ESTADOS_TECNICOS.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </div>

            <div>
              <select
                className="w-full border border-gray-300 dark:border-zinc-600 bg-white dark:bg-zinc-900 text-gray-900 dark:text-white p-2 rounded-lg text-sm focus:ring-2 focus:ring-[var(--brand-primary)]"
                value={fRol}
                onChange={(e) => setFRol(e.target.value)}
              >
                <option value="">Todos los roles</option>
                <option value="DOCENTE">DOCENTE</option>
                <option value="ESTUDIANTE">ESTUDIANTE</option>
                <option value="null">(sin rol)</option>
              </select>
            </div>
          </div>

          {hayFiltrosActivos && (
            <button
              onClick={limpiarFiltros}
              className="text-sm text-[var(--brand-primary)] hover:text-[var(--brand-accent)] dark:hover:text-[var(--brand-accent)] font-medium mt-3 inline-flex items-center gap-1"
            >
              <X className="w-3 h-3" />
              Limpiar filtros
            </button>
          )}
        </div>

        {/* Tabla */}
        <div className="overflow-x-auto">
          {loadingList && !initialLoadDone ? (
            <div className="p-5">
              <TableSkeleton />
            </div>
          ) : equiposFiltrados.length === 0 ? (
            <div className="p-12 text-center">
              <AlertCircle className="w-12 h-12 text-gray-400 dark:text-gray-600 mx-auto mb-4" />
              <p className="text-gray-600 dark:text-gray-400">
                {hayFiltrosActivos ? "No se encontraron equipos con los filtros aplicados" : "No hay equipos registrados"}
              </p>
            </div>
          ) : (
            <>
              <table className="w-full text-sm">
                <thead className="bg-gray-50 dark:bg-zinc-700/50 border-b border-gray-200 dark:border-zinc-700">
                  <tr>
                    <th className="px-4 py-3 text-left font-semibold text-gray-700 dark:text-gray-300">Código QR</th>
                    <th className="px-4 py-3 text-left font-semibold text-gray-700 dark:text-gray-300">Tipo</th>
                    <th className="px-4 py-3 text-left font-semibold text-gray-700 dark:text-gray-300">Marca</th>
                    <th className="px-4 py-3 text-left font-semibold text-gray-700 dark:text-gray-300">Modelo</th>
                    <th className="px-4 py-3 text-left font-semibold text-gray-700 dark:text-gray-300">Estado Op.</th>
                    <th className="px-4 py-3 text-left font-semibold text-gray-700 dark:text-gray-300">Estado Téc.</th>
                    <th className="px-4 py-3 text-center font-semibold text-gray-700 dark:text-gray-300">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200 dark:divide-zinc-700">
                  {equiposPaginados.map((e) => {
                    const tipoTxt = typeof e.tipo === "string" ? e.tipo : e.tipo?.nombre ?? "—";
                    return (
                      <tr key={e.id} className="relative hover:bg-gray-50 dark:hover:bg-zinc-700/30 transition-colors">
                        <td className="px-4 py-3 font-mono text-xs text-gray-900 dark:text-gray-100"><Link href={`/equipos/detalle/${e.id}`} aria-label={`Ver detalle de equipo ${e.codigoQR ?? e.id}`} className="absolute inset-0 z-0 rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--brand-primary)]"/><span className="relative z-10 pointer-events-none">{e.codigoQR ?? "—"}</span></td>
                        <td className="px-4 py-3 text-gray-900 dark:text-gray-100">{tipoTxt}</td>
                        <td className="px-4 py-3 text-gray-600 dark:text-gray-400">{e.marca?.nombre ?? "—"}</td>
                        <td className="px-4 py-3 text-gray-600 dark:text-gray-400">{e.modelo?.nombre ?? "—"}</td>
                        <td className="px-4 py-3">
                          <span className={`inline-flex px-2 py-1 rounded-full text-xs font-medium ${
                            e.estadoOperativo === "ACTIVO"
                              ? "bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400"
                              : e.estadoOperativo === "INACTIVO"
                              ? "bg-gray-100 text-gray-800 dark:bg-gray-700 dark:text-gray-300"
                              : "bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-400"
                          }`}>
                            {etiquetaEstado(e.estadoOperativo)}
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          <span className={`inline-flex px-2 py-1 rounded-full text-xs font-medium ${
                            e.estadoTecnico === "OK"
                              ? "bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400"
                              : e.estadoTecnico === "FALLA_REPORTADA"
                              ? "bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-400"
                              : e.estadoTecnico === "EN_REPARACION"
                              ? "bg-yellow-100 text-yellow-800 dark:bg-yellow-900/30 dark:text-yellow-400"
                              : "bg-teal-100 text-teal-800 dark:bg-teal-900/30 dark:text-teal-400"
                          }`}>
                            {etiquetaEstado(e.estadoTecnico)}
                          </span>
                        </td>
                        <td className="relative z-10 px-4 py-3">
                          <div className="relative z-10 flex gap-2 justify-center items-center">
                            <button
                              className="text-blue-600 dark:text-blue-400 hover:text-blue-800 dark:hover:text-blue-300 text-sm font-medium inline-flex items-center gap-1"
                              onClick={() => abrirEdicion(e)}
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                              Editar
                            </button>
                            <button
                              className="text-red-600 dark:text-red-400 hover:text-red-800 dark:hover:text-red-300 text-sm font-medium inline-flex items-center gap-1 disabled:opacity-50 disabled:cursor-not-allowed"
                              onClick={() => darDeBaja(e.id)}
                              disabled={givingDownId === e.id}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              {givingDownId === e.id ? "..." : "Baja"}
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>

              {/* Paginación */}
              <div className="p-4 border-t border-gray-200 dark:border-zinc-700">
                <Pagination
                  currentPage={currentPage}
                  totalPages={totalPages}
                  onPageChange={setCurrentPage}
                  totalItems={totalItems}
                  itemsPerPage={itemsPerPage}
                />
              </div>
            </>
          )}
        </div>
      </section>

      {/* Modal de edición */}
      {editando && (() => {
        const tipoTxt = typeof editando.tipo === "string" ? editando.tipo : editando.tipo?.nombre ?? "";
        const tipoEquipo = tipos.find((t) => t.nombre === tipoTxt);
        const allowDocente = !!tipoEquipo?.allowRolDocente;

        return (
          <Portal>
            <div className="fixed inset-0 z-[70] grid place-items-center bg-black/40 p-4" onClick={() => setEditando(null)} role="dialog" aria-modal="true">
              <div
                className="w-full max-w-md rounded-xl bg-white dark:bg-zinc-900 border border-gray-200 dark:border-zinc-700 shadow-lg"
                onClick={(event) => event.stopPropagation()}>
              <div className="border-b border-gray-200 dark:border-zinc-700 px-5 py-4">
                <h3 className="text-lg font-semibold text-gray-900 dark:text-white">Editar equipo</h3>
                <p className="text-sm text-gray-600 dark:text-gray-400 mt-1">
                  {editando.codigoQR ? `Código: ${editando.codigoQR}` : `ID: ${editando.id}`} • {tipoTxt}
                </p>
              </div>

              <div className="px-5 py-4 space-y-4">
                {/* Estado Operativo */}
                <div>
                  <label className="flex items-center gap-2 text-sm font-medium mb-2 text-gray-700 dark:text-gray-300">
                    <Activity className="w-4 h-4 text-gray-500" />
                    Estado Operativo
                  </label>
                  <select
                    className="w-full border border-gray-300 dark:border-zinc-600 bg-white dark:bg-zinc-900 text-gray-900 dark:text-white p-2.5 rounded-lg focus:ring-2 focus:ring-[var(--brand-primary)] focus:border-[var(--brand-primary)]"
                    value={editEstadoOperativo}
                    onChange={(e) => setEditEstadoOperativo(e.target.value)}
                  >
                    {ESTADOS_OPERATIVOS.filter(s => s !== "ACTIVO").map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                  <p className="text-xs text-gray-500 dark:text-gray-400 mt-1.5">
                    ℹ️ ACTIVO solo se asigna al colocar en layout
                  </p>
                </div>

                {/* Estado Técnico */}
                <div>
                  <label className="flex items-center gap-2 text-sm font-medium mb-2 text-gray-700 dark:text-gray-300">
                    <Activity className="w-4 h-4 text-gray-500" />
                    Estado Técnico
                  </label>
                  <select
                    className="w-full border border-gray-300 dark:border-zinc-600 bg-white dark:bg-zinc-900 text-gray-900 dark:text-white p-2.5 rounded-lg focus:ring-2 focus:ring-[var(--brand-primary)] focus:border-[var(--brand-primary)]"
                    value={editEstadoTecnico}
                    onChange={(e) => setEditEstadoTecnico(e.target.value)}
                  >
                    {ESTADOS_TECNICOS.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Rol */}
                {allowDocente && (
                  <div>
                    <label className="flex items-center gap-2 text-sm font-medium mb-2 text-gray-700 dark:text-gray-300">
                      <GraduationCap className="w-4 h-4 text-gray-500" />
                      Rol
                    </label>
                    <select
                      className="w-full border border-gray-300 dark:border-zinc-600 bg-white dark:bg-zinc-900 text-gray-900 dark:text-white p-2.5 rounded-lg focus:ring-2 focus:ring-[var(--brand-primary)] focus:border-[var(--brand-primary)]"
                      value={editRol || ""}
                      onChange={(e) => setEditRol(e.target.value || null)}
                    >
                      <option value="">(sin rol)</option>
                      <option value="DOCENTE">DOCENTE</option>
                      <option value="ESTUDIANTE">ESTUDIANTE</option>
                    </select>
                  </div>
                )}
              </div>

              <div className="flex items-center justify-end gap-2 px-5 py-4 border-t border-gray-200 dark:border-zinc-700">
                <button
                  onClick={() => setEditando(null)}
                  className="btn-secondary h-9 rounded-lg px-4 text-sm"
                  disabled={saving}
                >
                  Cancelar
                </button>
                <button
                  onClick={guardarEdicion}
                  className="h-9 rounded-lg px-4 text-sm text-[var(--theme-button-primary-text)] bg-[var(--theme-button-primary-bg)] hover:bg-[var(--theme-button-primary-hover-bg)] disabled:opacity-50 disabled:cursor-not-allowed"
                  disabled={saving}
                >
                  {saving ? "Guardando..." : "Guardar"}
                </button>
              </div>
            </div>
          </div>
        </Portal>
        );
      })()}
    </div>
  );
}
