"use client";
import { apiFetch } from "@/lib/api/client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import {
  Edit,
  Trash2,
  Plus,
  ChevronRight,
  Settings,
  X,
  Beaker,
  School,
  MapPin,
  GraduationCap,
  Info,
  Circle,
  Loader2,
} from "lucide-react";
import { TipoIcon } from "@/components/ui/TipoIcon";
import { IconSelector } from "@/components/ui/IconSelector";

/* ---------- Tipos ---------- */
type Tipo = {
  id: number;
  nombre: string;
  icono: string;
  allowLaboratorio: boolean;
  allowAula: boolean;
  allowSinUbicacion: boolean;
  allowRolDocente: boolean;
  maxPorLaboratorio?: number | null;
  maxPorAula?: number | null;
};
type Marca = { id: number; nombre: string };
type Modelo = { id: number; nombre: string };

type ModalData =
  | { tipo: "tipo"; data?: Tipo }
  | { tipo: "marca"; data?: Marca }
  | { tipo: "modelo"; data?: Modelo }
  | null;

/* ---------- estilos reutilizables ---------- */
const btnPrimary =
  "inline-flex items-center justify-center gap-2 h-9 px-3 rounded-lg bg-[var(--theme-button-primary-bg)] hover:bg-[var(--theme-button-primary-hover-bg)] text-[var(--theme-button-primary-text)] text-sm font-medium whitespace-nowrap shadow shrink-0 transition-colors disabled:opacity-50 disabled:cursor-not-allowed";

const btnSecondary =
  "inline-flex items-center justify-center gap-2 h-9 px-3 rounded-lg bg-gray-100 hover:bg-gray-200 text-gray-700 text-sm font-medium whitespace-nowrap transition-colors";

const chipItemBase =
  "border border-gray-200 rounded-lg px-3 py-2.5 min-h-[48px] flex justify-between items-center transition-all hover:shadow-md cursor-pointer select-none bg-white";
const chipItemActive = "ring-2 ring-[var(--brand-primary)] bg-[var(--brand-primary)]/10 border-[var(--brand-primary)]";

function clampName(s: string, limit: number) {
  return s.length > limit ? s.slice(0, limit) : s;
}

/* ---------- Modal Editor ---------- */
function ModalEditor({
  title,
  maxLength,
  initialName,
  initialIcono,
  showIconSelector,
  loading,
  loadingIcon,
  onCancel,
  onSave,
}: {
  title: string;
  maxLength: number;
  initialName?: string;
  initialIcono?: string;
  showIconSelector?: boolean;
  loading?: boolean;
  loadingIcon?: boolean;
  onCancel: () => void;
  onSave: (nombre: string, icono?: string) => void;
}) {
  const [nombre, setNombre] = useState<string>(clampName(initialName ?? "", maxLength));
  const [icono, setIcono] = useState<string>(initialIcono ?? "monitor-speaker");

  // Actualizar el icono y nombre cuando cambien (cuando se abre el modal)
  useEffect(() => {
    if (initialIcono) {
      setIcono(initialIcono);
    }
  }, [initialIcono]);

  useEffect(() => {
    if (initialName !== undefined) {
      setNombre(clampName(initialName, maxLength));
    }
  }, [initialName, maxLength]);

  if (typeof document === "undefined") return null;

  return createPortal(
    <div className="fixed inset-0 z-[10000000]">
      <div className="absolute inset-0 bg-black/60" onClick={onCancel} />
      <div className="relative min-h-screen w-full flex items-center justify-center p-4">
        <div
          className="bg-white dark:bg-zinc-900 rounded-xl shadow-lg p-6 w-full max-w-md relative max-h-[90vh] overflow-y-auto"
          onClick={(e) => e.stopPropagation()}
        >
          <h3 className="text-lg font-semibold mb-4 text-gray-900 dark:text-white">{title}</h3>

          <div className="space-y-4">
            <label className="block text-sm font-medium text-gray-600 dark:text-gray-300">
              Nombre
              <input
                type="text"
                value={nombre}
                onChange={(e) => setNombre(clampName(e.target.value, maxLength))}
                maxLength={maxLength}
                className="border rounded-lg w-full px-3 py-2 mt-1 dark:bg-zinc-800 dark:border-zinc-700 dark:text-white"
                disabled={loading}
              />
              <span className="text-xs text-gray-500 dark:text-gray-400">
                Máx. {maxLength} caracteres
              </span>
            </label>

            {showIconSelector && (
              <IconSelector selected={icono} onSelect={setIcono} loading={loadingIcon} />
            )}
          </div>

          <div className="flex justify-end gap-2 mt-6">
            <button onClick={onCancel} className={btnSecondary} disabled={loading}>
              Cancelar
            </button>
            <button
              onClick={() => {
                const n = nombre.trim();
                if (!n) return alert("Ingresa un nombre válido.");
                onSave(n, showIconSelector ? icono : undefined);
              }}
              className={btnPrimary}
              disabled={loading}
            >
              {loading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Guardando...
                </>
              ) : (
                "Guardar"
              )}
            </button>
          </div>

          <button
            onClick={onCancel}
            className="absolute top-2 right-3 text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 text-2xl leading-none"
            aria-label="Cerrar"
          >
            ×
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}

/* ---------- Modal de Configuración ---------- */
function ConfigModal({
  tipo,
  loadingFlags,
  onClose,
  onToggleFlag,
  onSetUnicoPorLaboratorio,
  onSetUnicoPorAula,
}: {
  tipo: Tipo;
  loadingFlags: Record<string, boolean>;
  onClose: () => void;
  onToggleFlag: (
    fld: keyof Pick<Tipo, "allowLaboratorio" | "allowAula" | "allowRolDocente">,
    value: boolean
  ) => void;
  onSetUnicoPorLaboratorio: (checked: boolean) => void;
  onSetUnicoPorAula: (checked: boolean) => void;
}) {
  if (typeof document === "undefined") return null;

  return createPortal(
    <div className="fixed inset-0 z-[10000000]">
      <div className="absolute inset-0 bg-black/60" onClick={onClose} />
      <div className="relative min-h-screen w-full flex items-center justify-center p-4">
        <div
          className="bg-white dark:bg-zinc-900 rounded-xl shadow-lg p-6 w-full max-w-2xl relative max-h-[90vh] overflow-y-auto"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between mb-6">
            <h3 className="text-lg font-semibold flex items-center gap-2 text-gray-900 dark:text-white">
              <Settings className="w-5 h-5 text-[var(--brand-primary)]" />
              Configuración de "{tipo.nombre}"
            </h3>
            <button
              onClick={onClose}
              className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 p-1 rounded hover:bg-gray-100 dark:hover:bg-zinc-800"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="space-y-4">
            {/* Ubicaciones permitidas */}
            <div className="bg-gray-50 dark:bg-zinc-800 rounded-lg p-4 border border-gray-200 dark:border-zinc-700">
              <h5 className="text-sm font-semibold text-gray-700 dark:text-gray-200 mb-3 flex items-center gap-2">
                <Beaker className="w-4 h-4 text-blue-600" />
                Ubicaciones permitidas
              </h5>
              <div className="mb-3 px-3 py-2 bg-blue-50 dark:bg-blue-500/10 border border-blue-200 dark:border-blue-500/30 rounded-lg flex items-start gap-2">
                <Info className="w-4 h-4 text-blue-600 dark:text-blue-400 mt-0.5 flex-shrink-0" />
                <p className="text-xs text-blue-700 dark:text-blue-300">
                  <strong>Nota:</strong> Todos los equipos pueden estar sin ubicación específica por
                  defecto. Solo marca las ubicaciones donde <em>sí</em> quieres permitir este tipo.
                </p>
              </div>

              <div className="space-y-2.5 pl-2">
                <label className="flex items-center gap-3 text-sm cursor-pointer hover:bg-white dark:hover:bg-zinc-700 p-2 rounded transition">
                  <input
                    type="checkbox"
                    checked={tipo.allowLaboratorio}
                    onChange={(e) => onToggleFlag("allowLaboratorio", e.target.checked)}
                    disabled={loadingFlags[`${tipo.id}-allowLaboratorio`]}
                    className="w-4 h-4 text-blue-600 disabled:opacity-50 disabled:cursor-not-allowed"
                  />
                  <Beaker className="w-4 h-4 text-blue-600" />
                  <span
                    className={`flex-1 dark:text-gray-200 ${loadingFlags[`${tipo.id}-allowLaboratorio`] ? "opacity-50" : ""}`}
                  >
                    {loadingFlags[`${tipo.id}-allowLaboratorio`] ? "Actualizando..." : "Laboratorio"}
                  </span>
                </label>

                {tipo.allowLaboratorio && (
                  <div className="ml-7 pl-3 border-l-2 border-blue-200 dark:border-blue-500/30 space-y-2">
                    <label className="flex items-center gap-3 text-sm cursor-pointer hover:bg-blue-50 dark:hover:bg-blue-500/10 p-2 rounded transition">
                      <input
                        type="checkbox"
                        checked={(tipo.maxPorLaboratorio ?? null) === 1}
                        onChange={(e) => onSetUnicoPorLaboratorio(e.target.checked)}
                        disabled={loadingFlags[`${tipo.id}-maxPorLaboratorio`]}
                        className="w-4 h-4 text-blue-600 disabled:opacity-50 disabled:cursor-not-allowed"
                      />
                      <MapPin className="w-3.5 h-3.5 text-blue-600" />
                      <span
                        className={`flex-1 text-xs dark:text-gray-200 ${loadingFlags[`${tipo.id}-maxPorLaboratorio`] ? "opacity-50" : ""}`}
                      >
                        {loadingFlags[`${tipo.id}-maxPorLaboratorio`]
                          ? "Actualizando..."
                          : "Único por laboratorio (máx. 1)"}
                      </span>
                    </label>
                  </div>
                )}

                <label className="flex items-center gap-3 text-sm cursor-pointer hover:bg-white dark:hover:bg-zinc-700 p-2 rounded transition">
                  <input
                    type="checkbox"
                    checked={tipo.allowAula}
                    onChange={(e) => onToggleFlag("allowAula", e.target.checked)}
                    disabled={loadingFlags[`${tipo.id}-allowAula`]}
                    className="w-4 h-4 text-green-600 disabled:opacity-50 disabled:cursor-not-allowed"
                  />
                  <School className="w-4 h-4 text-green-600" />
                  <span
                    className={`flex-1 dark:text-gray-200 ${loadingFlags[`${tipo.id}-allowAula`] ? "opacity-50" : ""}`}
                  >
                    {loadingFlags[`${tipo.id}-allowAula`] ? "Actualizando..." : "Aula"}
                  </span>
                </label>

                {tipo.allowAula && (
                  <div className="ml-7 pl-3 border-l-2 border-green-200 dark:border-green-500/30 space-y-2">
                    <label className="flex items-center gap-3 text-sm cursor-pointer hover:bg-green-50 dark:hover:bg-green-500/10 p-2 rounded transition">
                      <input
                        type="checkbox"
                        checked={(tipo.maxPorAula ?? null) === 1}
                        onChange={(e) => onSetUnicoPorAula(e.target.checked)}
                        disabled={loadingFlags[`${tipo.id}-maxPorAula`]}
                        className="w-4 h-4 text-green-600 disabled:opacity-50 disabled:cursor-not-allowed"
                      />
                      <MapPin className="w-3.5 h-3.5 text-green-600" />
                      <span
                        className={`flex-1 text-xs dark:text-gray-200 ${loadingFlags[`${tipo.id}-maxPorAula`] ? "opacity-50" : ""}`}
                      >
                        {loadingFlags[`${tipo.id}-maxPorAula`] ? "Actualizando..." : "Único por aula (máx. 1)"}
                      </span>
                    </label>
                  </div>
                )}
              </div>
            </div>

            {/* Otras configuraciones */}
            <div className="bg-gray-50 dark:bg-zinc-800 rounded-lg p-4 border border-gray-200 dark:border-zinc-700">
              <h5 className="text-sm font-semibold text-gray-700 dark:text-gray-200 mb-3 flex items-center gap-2">
                <Circle className="w-2 h-2 fill-orange-500 text-orange-500" />
                Otras configuraciones
              </h5>
              <div className="space-y-2.5 pl-2">
                <label className="flex items-center gap-3 text-sm cursor-pointer hover:bg-white dark:hover:bg-zinc-700 p-2 rounded transition">
                  <input
                    type="checkbox"
                    checked={tipo.allowRolDocente}
                    onChange={(e) => onToggleFlag("allowRolDocente", e.target.checked)}
                    disabled={loadingFlags[`${tipo.id}-allowRolDocente`]}
                    className="w-4 h-4 text-orange-600 disabled:opacity-50 disabled:cursor-not-allowed"
                  />
                  <GraduationCap className="w-4 h-4 text-orange-600" />
                  <span
                    className={`flex-1 dark:text-gray-200 ${loadingFlags[`${tipo.id}-allowRolDocente`] ? "opacity-50" : ""}`}
                  >
                    {loadingFlags[`${tipo.id}-allowRolDocente`]
                      ? "Actualizando..."
                      : "Permite marcar como DOCENTE/ESTUDIANTE"}
                  </span>
                </label>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}

/* ---------- Componente principal ---------- */
export default function CatalogoPage() {
  const [tipos, setTipos] = useState<Tipo[]>([]);
  const [tipoId, setTipoId] = useState<number | null>(null);

  const [marcas, setMarcas] = useState<Marca[]>([]);
  const [marcaId, setMarcaId] = useState<number | null>(null);

  const [modelos, setModelos] = useState<Modelo[]>([]);
  const [selectedModeloId, setSelectedModeloId] = useState<number | null>(null);

  const [initialLoading, setInitialLoading] = useState(true);
  const [loading, setLoading] = useState(false);
  const [loadingIcon, setLoadingIcon] = useState(false);
  const [modal, setModal] = useState<ModalData>(null);
  const [showConfig, setShowConfig] = useState(false);

  const [loadingFlags, setLoadingFlags] = useState<Record<string, boolean>>({});
  const [deletingTipo, setDeletingTipo] = useState<number | null>(null);
  const [deletingMarca, setDeletingMarca] = useState<number | null>(null);
  const [deletingModelo, setDeletingModelo] = useState<number | null>(null);
  const [updatingIconTipoId, setUpdatingIconTipoId] = useState<number | null>(null);

  /* ---------------- CARGAS ---------------- */
  // Cache de marcas y modelos para navegación instantánea
  const [marcasCache, setMarcasCache] = useState<Record<number, Marca[]>>({});
  const [modelosCache, setModelosCache] = useState<Record<string, Modelo[]>>({});

  async function loadTipos() {
    try {
      const res = await apiFetch("/api/catalogo/tipos", {
        cache: 'no-store',
        headers: { 'Cache-Control': 'no-cache' }
      });
      const arr = await res.json();
      setTipos(arr);
      if (arr.length && !tipoId) setTipoId(arr[0].id);
    } catch {
      setTipos([]);
    }
  }

  // Precarga inicial de TODO en una sola llamada
  useEffect(() => {
    async function loadAll() {
      setInitialLoading(true);
      try {
        // UNA SOLA llamada que devuelve todo
        const res = await apiFetch("/api/catalogo/all", {
          cache: 'no-store',
          headers: { 'Cache-Control': 'no-cache' }
        });
        const data = await res.json();

        // Configurar tipos
        setTipos(data.tipos);
        setMarcasCache(data.marcasPorTipo);
        setModelosCache(data.modelosPorMarcaTipo);

        // Seleccionar el primer tipo si existe
        if (data.tipos.length > 0) {
          const firstTipoId = data.tipos[0].id;
          setTipoId(firstTipoId);

          // Obtener marcas del primer tipo desde el cache
          const marcasDelTipo = data.marcasPorTipo[firstTipoId] || [];
          setMarcas(marcasDelTipo);

          // Seleccionar la primera marca si existe
          if (marcasDelTipo.length > 0) {
            const firstMarcaId = marcasDelTipo[0].id;
            setMarcaId(firstMarcaId);

            // Obtener modelos desde el cache
            const key = `${firstMarcaId}-${firstTipoId}`;
            const modelosDelTipo = data.modelosPorMarcaTipo[key] || [];
            setModelos(modelosDelTipo);
          }
        }
      } catch (error) {
        console.error("Error loading catalog data:", error);
      } finally {
        setInitialLoading(false);
      }
    }

    loadAll();
  }, []);

  useEffect(() => {
    if (!tipoId || initialLoading) return;
    setMarcaId(null);
    setModelos([]);
    setSelectedModeloId(null);

    // Usar cache si existe, sino hacer fetch
    if (marcasCache[tipoId]) {
      setMarcas(marcasCache[tipoId]);
    } else {
      apiFetch(`/api/catalogo/marcas?tipoId=${tipoId}`, {
        cache: 'no-store',
        headers: { 'Cache-Control': 'no-cache' }
      })
        .then((r) => r.json())
        .then((data) => {
          setMarcas(data);
          setMarcasCache((prev) => ({ ...prev, [tipoId]: data }));
        })
        .catch(() => setMarcas([]));
    }
  }, [tipoId, initialLoading, marcasCache]);

  useEffect(() => {
    if (!marcaId || !tipoId || initialLoading) return;
    setSelectedModeloId(null);

    // Usar cache si existe, sino hacer fetch
    const key = `${marcaId}-${tipoId}`;
    if (modelosCache[key]) {
      setModelos(modelosCache[key]);
    } else {
      apiFetch(`/api/catalogo/modelos?marcaId=${marcaId}&tipoId=${tipoId}`, {
        cache: 'no-store',
        headers: { 'Cache-Control': 'no-cache' }
      })
        .then((r) => r.json())
        .then((data) => {
          setModelos(data);
          setModelosCache((prev) => ({ ...prev, [key]: data }));
        })
        .catch(() => setModelos([]));
    }
  }, [marcaId, tipoId, initialLoading, modelosCache]);

  /* ---------------- CRUD ---------------- */
  async function toggleFlag(
    fld: keyof Pick<Tipo, "allowLaboratorio" | "allowAula" | "allowRolDocente">,
    value: boolean
  ) {
    if (!tipoId) return;
    const flagKey = `${tipoId}-${fld}`;
    setLoadingFlags((prev) => ({ ...prev, [flagKey]: true }));
    try {
      await apiFetch(`/api/catalogo/tipos/${tipoId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ [fld]: value }),
      });
      loadTipos();
    } finally {
      setLoadingFlags((prev) => ({ ...prev, [flagKey]: false }));
    }
  }

  async function setUnicoPorLaboratorio(checked: boolean) {
    if (!tipoId) return;
    const flagKey = `${tipoId}-maxPorLaboratorio`;
    setLoadingFlags((prev) => ({ ...prev, [flagKey]: true }));
    try {
      await apiFetch(`/api/catalogo/tipos/${tipoId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ maxPorLaboratorio: checked ? 1 : null }),
      });
      loadTipos();
    } finally {
      setLoadingFlags((prev) => ({ ...prev, [flagKey]: false }));
    }
  }

  async function setUnicoPorAula(checked: boolean) {
    if (!tipoId) return;
    const flagKey = `${tipoId}-maxPorAula`;
    setLoadingFlags((prev) => ({ ...prev, [flagKey]: true }));
    try {
      await apiFetch(`/api/catalogo/tipos/${tipoId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ maxPorAula: checked ? 1 : null }),
      });
      loadTipos();
    } finally {
      setLoadingFlags((prev) => ({ ...prev, [flagKey]: false }));
    }
  }

  async function handleSaveTipo(nombre: string, icono?: string) {
    setLoading(true);
    const data = modal?.tipo === "tipo" ? (modal.data as Tipo) : undefined;
    const method = data?.id ? "PUT" : "POST";
    const url = data?.id ? `/api/catalogo/tipos/${data.id}` : `/api/catalogo/tipos`;

    // Si está editando y cambió el icono, mostrar loading en el icono
    if (data?.id && icono && icono !== data.icono) {
      setLoadingIcon(true);
      setUpdatingIconTipoId(data.id);
    }

    try {
      const res = await apiFetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...data, nombre: clampName(nombre, 20), icono }),
      });

      if (res.ok) {
        const savedTipo = await res.json();

        // Actualizar el estado local inmediatamente
        setTipos(prevTipos => {
          if (data?.id) {
            // Editar tipo existente
            return prevTipos.map(t => t.id === data.id ? { ...t, nombre: clampName(nombre, 20), icono: icono || t.icono } : t);
          } else {
            // Nuevo tipo
            return [...prevTipos, savedTipo];
          }
        });

        setModal(null);
        setLoadingIcon(false);
        setUpdatingIconTipoId(null);
      } else {
        const err = await res.json().catch(() => ({}));
        alert(err.error || "Error al guardar tipo.");
        setLoadingIcon(false);
        setUpdatingIconTipoId(null);
      }
    } finally {
      setLoading(false);
    }
  }

  async function handleDeleteTipo(id: number) {
    if (!confirm("¿Seguro que deseas eliminar este tipo?")) return;
    setDeletingTipo(id);
    try {
      const res = await apiFetch(`/api/catalogo/tipos/${id}`, { method: "DELETE" });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) return alert(out.error || "No se pudo eliminar el tipo.");
      if (tipoId === id) setTipoId(null);
      loadTipos();
    } finally {
      setDeletingTipo(null);
    }
  }

  async function handleSaveMarca(nombre: string) {
    if (!tipoId) return alert("Selecciona un tipo primero.");
    setLoading(true);
    const data = modal?.tipo === "marca" ? (modal.data as Marca) : undefined;
    const method = data?.id ? "PUT" : "POST";
    const url = data?.id ? `/api/catalogo/marcas/${data.id}` : `/api/catalogo/marcas`;
    const res = await apiFetch(url, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...data, nombre: clampName(nombre, 20), tipoId }),
    });
    setLoading(false);
    if (res.ok) {
      setModal(null);
      const arr = await apiFetch(`/api/catalogo/marcas?tipoId=${tipoId}`, {
        cache: 'no-store',
        headers: { 'Cache-Control': 'no-cache' }
      }).then((r) => r.json());
      setMarcas(arr);
      // Actualizar cache
      setMarcasCache((prev) => ({ ...prev, [tipoId]: arr }));
    } else {
      const e = await res.json().catch(() => ({}));
      alert(e?.error || "Error al guardar marca.");
    }
  }

  async function handleDeleteMarca(id: number) {
    if (!confirm("¿Seguro que deseas eliminar esta marca?")) return;
    setDeletingMarca(id);
    try {
      const res = await apiFetch(`/api/catalogo/marcas/${id}`, { method: "DELETE" });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) return alert(out.error || "No se pudo eliminar la marca.");
      if (marcaId === id) setMarcaId(null);
      if (tipoId) {
        const arr = await apiFetch(`/api/catalogo/marcas?tipoId=${tipoId}`, {
          cache: 'no-store',
          headers: { 'Cache-Control': 'no-cache' }
        }).then((r) => r.json());
        setMarcas(arr);
        // Actualizar cache
        setMarcasCache((prev) => ({ ...prev, [tipoId]: arr }));
      }
    } finally {
      setDeletingMarca(null);
    }
  }

  async function handleSaveModelo(nombre: string) {
    if (!tipoId || !marcaId) return alert("Selecciona tipo y marca.");
    setLoading(true);
    const data = modal?.tipo === "modelo" ? (modal.data as Modelo) : undefined;
    const method = data?.id ? "PUT" : "POST";
    const url = data?.id ? `/api/catalogo/modelos/${data.id}` : `/api/catalogo/modelos`;
    const res = await apiFetch(url, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...data,
        nombre: clampName(nombre, 50),
        marcaId,
        tipoId,
      }),
    });
    setLoading(false);
    if (res.ok) {
      setModal(null);
      const arr = await apiFetch(`/api/catalogo/modelos?marcaId=${marcaId}&tipoId=${tipoId}`, {
        cache: 'no-store',
        headers: { 'Cache-Control': 'no-cache' }
      }).then((r) =>
        r.json()
      );
      setModelos(arr);
      // Actualizar cache
      const key = `${marcaId}-${tipoId}`;
      setModelosCache((prev) => ({ ...prev, [key]: arr }));
    } else {
      const e = await res.json().catch(() => ({}));
      alert(e?.error || "Error al guardar modelo.");
    }
  }

  async function handleDeleteModelo(id: number) {
    if (!confirm("¿Seguro que deseas eliminar este modelo?")) return;
    setDeletingModelo(id);
    try {
      const res = await apiFetch(`/api/catalogo/modelos/${id}`, { method: "DELETE" });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) return alert(out.error || "No se pudo eliminar el modelo.");
      if (tipoId && marcaId) {
        const arr = await apiFetch(`/api/catalogo/modelos?marcaId=${marcaId}&tipoId=${tipoId}`, {
          cache: 'no-store',
          headers: { 'Cache-Control': 'no-cache' }
        }).then((r) =>
          r.json()
        );
        setModelos(arr);
        // Actualizar cache
        const key = `${marcaId}-${tipoId}`;
        setModelosCache((prev) => ({ ...prev, [key]: arr }));
      }
    } finally {
      setDeletingModelo(null);
    }
  }

  const currentTipo = tipos.find((t) => t.id === tipoId);
  const currentMarca = marcas.find((m) => m.id === marcaId);
  const currentModelo = modelos.find((m) => m.id === selectedModeloId);

  // Verificar si hay configuraciones activas
  const hasActiveConfig =
    currentTipo &&
    (currentTipo.allowLaboratorio ||
      currentTipo.allowAula ||
      currentTipo.allowRolDocente ||
      currentTipo.maxPorLaboratorio === 1 ||
      currentTipo.maxPorAula === 1);

  // Estado de carga inicial
  if (initialLoading) {
    return (
      <div className="p-6 flex items-center justify-center min-h-screen">
        <div className="text-center">
          <Loader2 className="w-12 h-12 animate-spin text-[var(--brand-primary)] mx-auto mb-4" />
          <p className="text-gray-600 dark:text-gray-400">Cargando catálogo...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="p-6 space-y-6">
      {/* Header con breadcrumb y botón de config */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold mb-2 dark:text-white">Gestor de Catálogo</h1>
          {currentTipo && (
            <div className="flex items-center gap-2 text-sm text-gray-600 dark:text-gray-400">
              {updatingIconTipoId === currentTipo.id ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <TipoIcon iconName={currentTipo.icono} className="w-4 h-4" />
              )}
              <span className="font-medium">{currentTipo.nombre}</span>
              {currentMarca && (
                <>
                  <ChevronRight className="w-4 h-4" />
                  <span>{currentMarca.nombre}</span>
                </>
              )}
              {currentModelo && (
                <>
                  <ChevronRight className="w-4 h-4" />
                  <span>{currentModelo.nombre}</span>
                </>
              )}
            </div>
          )}
        </div>

        {currentTipo && (
          <button
            onClick={() => setShowConfig(true)}
            className="inline-flex items-center justify-center gap-2 h-9 px-3 rounded-lg bg-[var(--theme-button-primary-bg)] hover:bg-[var(--theme-button-primary-hover-bg)] text-[var(--theme-button-primary-text)] text-sm font-medium whitespace-nowrap shadow shrink-0 transition-colors"
            title="Configuración del tipo"
          >
            <Settings className="w-4 h-4" />
            Configuración
          </button>
        )}
      </div>

      {/* 3 Columnas Kanban */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Columna 1: Tipos */}
        <section className="bg-white dark:bg-zinc-900 rounded-xl shadow border border-gray-200 dark:border-zinc-700">
          <div className="p-4 border-b border-gray-200 dark:border-zinc-700 bg-gray-50 dark:bg-zinc-800 rounded-t-xl">
            <div className="flex items-center justify-between mb-2">
              <h2 className="font-semibold text-gray-800 dark:text-white">Tipos de equipo</h2>
              <button onClick={() => setModal({ tipo: "tipo" })} className={btnPrimary}>
                <Plus className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-gray-500 dark:text-gray-400">{tipos.length} tipo(s)</p>
          </div>

          <div className="p-3 space-y-2 max-h-[600px] overflow-y-auto">
            {tipos.map((t) => (
              <div
                key={t.id}
                className={`${chipItemBase} ${tipoId === t.id ? chipItemActive : ""} dark:bg-zinc-800 dark:border-zinc-700`}
                onClick={() => setTipoId(t.id)}
              >
                <div className="flex items-center gap-2 flex-1 min-w-0">
                  {updatingIconTipoId === t.id ? (
                    <Loader2 className="w-5 h-5 text-[var(--brand-primary)] shrink-0 animate-spin" />
                  ) : (
                    <TipoIcon iconName={t.icono} className="w-5 h-5 text-[var(--brand-primary)] shrink-0" />
                  )}
                  <span className="font-medium text-gray-700 dark:text-gray-200 truncate" title={t.nombre}>
                    {t.nombre}
                  </span>
                </div>
                <div className="flex gap-2 shrink-0">
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      setModal({ tipo: "tipo", data: t });
                    }}
                    title="Editar"
                    disabled={deletingTipo === t.id}
                    className="disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <Edit className="w-4 h-4 text-gray-500 hover:text-blue-600 dark:text-gray-400" />
                  </button>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDeleteTipo(t.id);
                    }}
                    title="Eliminar"
                    disabled={deletingTipo === t.id}
                    className="disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <Trash2
                      className={`w-4 h-4 ${
                        deletingTipo === t.id ? "text-red-300 animate-pulse" : "text-red-500 hover:text-red-700"
                      }`}
                    />
                  </button>
                </div>
              </div>
            ))}
            {tipos.length === 0 && (
              <p className="text-sm text-gray-500 dark:text-gray-400 text-center py-8">
                No hay tipos registrados.
              </p>
            )}
          </div>
        </section>

        {/* Columna 2: Marcas */}
        <section className="bg-white dark:bg-zinc-900 rounded-xl shadow border border-gray-200 dark:border-zinc-700">
          <div className="p-4 border-b border-gray-200 dark:border-zinc-700 bg-gray-50 dark:bg-zinc-800 rounded-t-xl">
            <div className="flex items-center justify-between mb-2">
              <h2 className="font-semibold text-gray-800 dark:text-white">Marcas</h2>
              <button
                onClick={() => setModal({ tipo: "marca" })}
                className={btnPrimary}
                disabled={!tipoId}
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-gray-500 dark:text-gray-400">
              {tipoId ? `${marcas.length} marca(s)` : "Selecciona un tipo"}
            </p>
          </div>

          <div className="p-3 space-y-2 max-h-[600px] overflow-y-auto">
            {!tipoId ? (
              <p className="text-sm text-gray-500 dark:text-gray-400 text-center py-8">
                Selecciona un tipo de equipo
              </p>
            ) : (
              <>
                {marcas.map((m) => (
                  <div
                    key={m.id}
                    className={`${chipItemBase} ${marcaId === m.id ? chipItemActive : ""} dark:bg-zinc-800 dark:border-zinc-700`}
                    onClick={() => setMarcaId(m.id)}
                  >
                    <span
                      className="font-medium text-gray-700 dark:text-gray-200 truncate flex-1"
                      title={m.nombre}
                    >
                      {m.nombre}
                    </span>
                    <div className="flex gap-2 shrink-0">
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          setModal({ tipo: "marca", data: m });
                        }}
                        disabled={deletingMarca === m.id}
                        className="disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        <Edit className="w-4 h-4 text-gray-500 hover:text-blue-600 dark:text-gray-400" />
                      </button>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeleteMarca(m.id);
                        }}
                        disabled={deletingMarca === m.id}
                        className="disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        <Trash2
                          className={`w-4 h-4 ${
                            deletingMarca === m.id
                              ? "text-red-300 animate-pulse"
                              : "text-red-500 hover:text-red-700"
                          }`}
                        />
                      </button>
                    </div>
                  </div>
                ))}
                {marcas.length === 0 && (
                  <p className="text-sm text-gray-500 dark:text-gray-400 text-center py-8">
                    No hay marcas para este tipo
                  </p>
                )}
              </>
            )}
          </div>
        </section>

        {/* Columna 3: Modelos */}
        <section className="bg-white dark:bg-zinc-900 rounded-xl shadow border border-gray-200 dark:border-zinc-700">
          <div className="p-4 border-b border-gray-200 dark:border-zinc-700 bg-gray-50 dark:bg-zinc-800 rounded-t-xl">
            <div className="flex items-center justify-between mb-2">
              <h2 className="font-semibold text-gray-800 dark:text-white">Modelos</h2>
              <button
                onClick={() => setModal({ tipo: "modelo" })}
                className={btnPrimary}
                disabled={!marcaId}
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-gray-500 dark:text-gray-400">
              {marcaId ? `${modelos.length} modelo(s)` : "Selecciona una marca"}
            </p>
          </div>

          <div className="p-3 space-y-2 max-h-[600px] overflow-y-auto">
            {!marcaId ? (
              <p className="text-sm text-gray-500 dark:text-gray-400 text-center py-8">
                Selecciona una marca
              </p>
            ) : (
              <>
                {modelos.map((m) => (
                  <div
                    key={m.id}
                    className={`${chipItemBase} ${
                      selectedModeloId === m.id ? chipItemActive : ""
                    } dark:bg-zinc-800 dark:border-zinc-700`}
                    onClick={() => setSelectedModeloId(m.id)}
                  >
                    <span
                      className="font-medium text-gray-700 dark:text-gray-200 truncate flex-1"
                      title={m.nombre}
                    >
                      {m.nombre}
                    </span>
                    <div className="flex gap-2 shrink-0">
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          setModal({ tipo: "modelo", data: m });
                        }}
                        disabled={deletingModelo === m.id}
                        className="disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        <Edit className="w-4 h-4 text-gray-500 hover:text-blue-600 dark:text-gray-400" />
                      </button>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeleteModelo(m.id);
                        }}
                        disabled={deletingModelo === m.id}
                        className="disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        <Trash2
                          className={`w-4 h-4 ${
                            deletingModelo === m.id
                              ? "text-red-300 animate-pulse"
                              : "text-red-500 hover:text-red-700"
                          }`}
                        />
                      </button>
                    </div>
                  </div>
                ))}
                {modelos.length === 0 && (
                  <p className="text-sm text-gray-500 dark:text-gray-400 text-center py-8">
                    No hay modelos para esta marca
                  </p>
                )}
              </>
            )}
          </div>
        </section>
      </div>

      {/* Modal de edición */}
      {modal && (
        <ModalEditor
          title={`${modal.data ? "Editar" : "Nuevo"} ${
            modal.tipo === "tipo" ? "Tipo" : modal.tipo === "marca" ? "Marca" : "Modelo"
          }`}
          maxLength={modal.tipo === "modelo" ? 50 : 20}
          initialName={(modal.data as any)?.nombre}
          initialIcono={modal.tipo === "tipo" ? (modal.data as Tipo)?.icono : undefined}
          showIconSelector={modal.tipo === "tipo"}
          loading={loading}
          loadingIcon={loadingIcon}
          onCancel={() => setModal(null)}
          onSave={(nombre, icono) => {
            if (modal.tipo === "tipo") handleSaveTipo(nombre, icono);
            else if (modal.tipo === "marca") handleSaveMarca(nombre);
            else handleSaveModelo(nombre);
          }}
        />
      )}

      {/* Modal de configuración */}
      {showConfig && currentTipo && (
        <ConfigModal
          tipo={currentTipo}
          loadingFlags={loadingFlags}
          onClose={() => setShowConfig(false)}
          onToggleFlag={toggleFlag}
          onSetUnicoPorLaboratorio={setUnicoPorLaboratorio}
          onSetUnicoPorAula={setUnicoPorAula}
        />
      )}
    </div>
  );
}
