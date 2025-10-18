"use client";

import { useEffect, useState } from "react";
import { Edit, Trash2, Plus, Layers, Laptop, MonitorSpeaker } from "lucide-react";

/* ---------- Tipos ---------- */
type Tipo = {
  id: number;
  nombre: string;
  allowLaboratorio: boolean;
  allowAula: boolean;
  allowSinUbicacion: boolean;
  allowRolDocente: boolean;
  maxPorLaboratorio?: number | null; // ✅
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
  "inline-flex items-center justify-center gap-2 h-9 px-3 rounded-lg bg-red-600 hover:bg-red-700 text-white text-sm font-medium whitespace-nowrap shadow shrink-0";

const chipItemBase =
  "border border-gray-200 rounded-lg px-3 py-2 min-h-[44px] flex justify-between items-center transition-colors ring-2 ring-transparent select-none";
const chipItemHover = "hover:bg-gray-50";
const chipItemActive = "ring-sky-500 bg-sky-50";

/* anchos fijos en desktop/tablet */
const W_TIPO_MARCA = "w-full md:w-[380px]";
const W_MODELO = "w-full md:w-[560px]";

function clampName(s: string, limit: number) {
  const t = s.trim();
  return t.length > limit ? t.slice(0, limit) : t;
}

/* ---------- modal reutilizable ---------- */
function ModalEditor({
  title,
  maxLength,
  initialName,
  loading,
  onCancel,
  onSave,
}: {
  title: string;
  maxLength: number;
  initialName?: string;
  loading?: boolean;
  onCancel: () => void;
  onSave: (nombre: string) => void;
}) {
  const [nombre, setNombre] = useState<string>(clampName(initialName ?? "", maxLength));
  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50">
      <div className="bg-white rounded-xl shadow-lg p-6 w-96 relative">
        <h3 className="text-lg font-semibold mb-3">{title}</h3>

        <label className="block text-sm font-medium text-gray-600">
          Nombre
          <input
            type="text"
            value={nombre}
            onChange={(e) => setNombre(clampName(e.target.value, maxLength))}
            maxLength={maxLength}
            className="border rounded-lg w-full px-3 py-2 mt-1"
          />
          <span className="text-xs text-gray-500">Máx. {maxLength} caracteres</span>
        </label>

        <div className="flex justify-end gap-2 mt-5">
          <button onClick={onCancel} className="px-4 py-2 text-sm bg-gray-100 hover:bg-gray-200 rounded">
            Cancelar
          </button>
          <button
            onClick={() => {
              const n = nombre.trim();
              if (!n) return alert("Ingresa un nombre válido.");
              onSave(n);
            }}
            className={btnPrimary}
            disabled={loading}
          >
            Guardar
          </button>
        </div>

        <button onClick={onCancel} className="absolute top-2 right-3 text-gray-400 hover:text-gray-600 text-lg">
          ×
        </button>
      </div>
    </div>
  );
}

export default function CatalogoPage() {
  const [tipos, setTipos] = useState<Tipo[]>([]);
  const [tipoId, setTipoId] = useState<number | null>(null);

  const [marcas, setMarcas] = useState<Marca[]>([]);
  const [marcaId, setMarcaId] = useState<number | null>(null);

  const [modelos, setModelos] = useState<Modelo[]>([]);
  const [selectedModeloId, setSelectedModeloId] = useState<number | null>(null);

  const [loading, setLoading] = useState(false);
  const [modal, setModal] = useState<ModalData>(null);

  // Estados de loading para acciones específicas
  const [loadingFlags, setLoadingFlags] = useState<Record<string, boolean>>({});
  const [deletingTipo, setDeletingTipo] = useState<number | null>(null);
  const [deletingMarca, setDeletingMarca] = useState<number | null>(null);
  const [deletingModelo, setDeletingModelo] = useState<number | null>(null);

  /* ---------------- CARGAS ---------------- */
  async function loadTipos() {
    try {
      const res = await fetch("/api/catalogo/tipos");
      const arr = await res.json();
      setTipos(arr);
      if (arr.length && !tipoId) setTipoId(arr[0].id);
    } catch {
      setTipos([]);
    }
  }
  useEffect(() => {
    loadTipos();
  }, []);

  useEffect(() => {
    if (!tipoId) return;
    setMarcaId(null);
    setModelos([]);
    setSelectedModeloId(null);
    fetch(`/api/catalogo/marcas?tipoId=${tipoId}`)
      .then((r) => r.json())
      .then(setMarcas)
      .catch(() => setMarcas([]));
  }, [tipoId]);

  useEffect(() => {
    if (!marcaId || !tipoId) return;
    setSelectedModeloId(null);
    fetch(`/api/catalogo/modelos?marcaId=${marcaId}&tipoId=${tipoId}`)
      .then((r) => r.json())
      .then(setModelos)
      .catch(() => setModelos([]));
  }, [marcaId, tipoId]);

  /* ---------------- CRUD ---------------- */
  async function toggleFlag(
    fld: keyof Pick<Tipo, "allowLaboratorio" | "allowAula" | "allowSinUbicacion" | "allowRolDocente">,
    value: boolean
  ) {
    if (!tipoId) return;
    const flagKey = `${tipoId}-${fld}`;
    setLoadingFlags((prev) => ({ ...prev, [flagKey]: true }));
    try {
      await fetch(`/api/catalogo/tipos/${tipoId}`, {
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
    await fetch(`/api/catalogo/tipos/${tipoId}`, {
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
    await fetch(`/api/catalogo/tipos/${tipoId}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ maxPorAula: checked ? 1 : null }),
    });
    loadTipos();
  } finally {
    setLoadingFlags((prev) => ({ ...prev, [flagKey]: false }));
  }
}


  async function handleSaveTipo(data: Partial<Tipo>) {
    setLoading(true);
    const method = data.id ? "PUT" : "POST";
    const url = data.id ? `/api/catalogo/tipos/${data.id}` : `/api/catalogo/tipos`;
    const res = await fetch(url, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...data, nombre: clampName(data.nombre ?? "", 20) }),
    });
    setLoading(false);
    if (res.ok) {
      setModal(null);
      loadTipos();
    } else {
      const err = await res.json().catch(() => ({}));
      alert(err.error || "Error al guardar tipo.");
    }
  }

  async function handleDeleteTipo(id: number) {
    if (!confirm("¿Seguro que deseas eliminar este tipo?")) return;
    setDeletingTipo(id);
    try {
      const res = await fetch(`/api/catalogo/tipos/${id}`, { method: "DELETE" });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) return alert(out.error || "No se pudo eliminar el tipo.");
      if (tipoId === id) setTipoId(null);
      loadTipos();
    } finally {
      setDeletingTipo(null);
    }
  }

  async function handleSaveMarca(data: Partial<Marca>) {
    if (!tipoId) return alert("Selecciona un tipo primero.");
    setLoading(true);
    const method = data.id ? "PUT" : "POST";
    const url = data.id ? `/api/catalogo/marcas/${data.id}` : `/api/catalogo/marcas`;
    const res = await fetch(url, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...data, nombre: clampName(data.nombre ?? "", 20), tipoId }),
    });
    setLoading(false);
    if (res.ok) {
      setModal(null);
      const arr = await fetch(`/api/catalogo/marcas?tipoId=${tipoId}`).then((r) => r.json());
      setMarcas(arr);
    } else {
      const e = await res.json().catch(() => ({}));
      alert(e?.error || "Error al guardar marca.");
    }
  }

  async function handleDeleteMarca(id: number) {
    if (!confirm("¿Seguro que deseas eliminar esta marca?")) return;
    setDeletingMarca(id);
    try {
      const res = await fetch(`/api/catalogo/marcas/${id}`, { method: "DELETE" });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) return alert(out.error || "No se pudo eliminar la marca.");
      if (marcaId === id) setMarcaId(null);
      if (tipoId) {
        const arr = await fetch(`/api/catalogo/marcas?tipoId=${tipoId}`).then((r) => r.json());
        setMarcas(arr);
      }
    } finally {
      setDeletingMarca(null);
    }
  }

  async function handleSaveModelo(data: Partial<Modelo>) {
    if (!tipoId || !marcaId) return alert("Selecciona tipo y marca.");
    setLoading(true);
    const method = data.id ? "PUT" : "POST";
    const url = data.id ? `/api/catalogo/modelos/${data.id}` : `/api/catalogo/modelos`;
    const res = await fetch(url, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...data,
        nombre: clampName(data.nombre ?? "", 50),
        marcaId,
        tipoId,
      }),
    });
    setLoading(false);
    if (res.ok) {
      setModal(null);
      const arr = await fetch(`/api/catalogo/modelos?marcaId=${marcaId}&tipoId=${tipoId}`).then((r) =>
        r.json()
      );
      setModelos(arr);
    } else {
      const e = await res.json().catch(() => ({}));
      alert(e?.error || "Error al guardar modelo.");
    }
  }

  async function handleDeleteModelo(id: number) {
    if (!confirm("¿Seguro que deseas eliminar este modelo?")) return;
    setDeletingModelo(id);
    try {
      const res = await fetch(`/api/catalogo/modelos/${id}`, { method: "DELETE" });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) return alert(out.error || "No se pudo eliminar el modelo.");
      if (tipoId && marcaId) {
        const arr = await fetch(`/api/catalogo/modelos?marcaId=${marcaId}&tipoId=${tipoId}`).then((r) =>
          r.json()
        );
        setModelos(arr);
      }
    } finally {
      setDeletingModelo(null);
    }
  }

  const currentTipo = tipos.find((t) => t.id === tipoId);

  return (
    <div className="p-6 space-y-8">
      <h1 className="text-2xl font-semibold">Gestor de Catálogo</h1>

      {/* Tipos */}
      <section className="bg-white rounded-xl shadow p-5">
        <div className="flex items-center justify-between mb-4">
          <h2 className="flex items-center gap-2 font-medium text-gray-800">
            <MonitorSpeaker className="w-5 h-5 text-red-600" /> Tipos de equipo
          </h2>
        <button onClick={() => setModal({ tipo: "tipo" })} className={btnPrimary}>
            <Plus className="w-4 h-4" /> Nuevo tipo
          </button>
        </div>

        {/* centrado y ancho fijo */}
        <div className="flex flex-wrap gap-3 justify-center">
          {tipos.map((t) => (
            <div
              key={t.id}
              className={`${chipItemBase} ${tipoId === t.id ? chipItemActive : chipItemHover} ${W_TIPO_MARCA}`}
              onClick={() => setTipoId(t.id)}
            >
              <span className="font-semibold text-gray-700 truncate min-w-0 flex-1" title={t.nombre}>
                {t.nombre}
              </span>
              <div className="flex justify-end gap-2 w-12 shrink-0">
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    setModal({ tipo: "tipo", data: t });
                  }}
                  title="Editar"
                  disabled={deletingTipo === t.id}
                  className="disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <Edit className="w-4 h-4 text-gray-500 hover:text-blue-600" />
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
                  <Trash2 className={`w-4 h-4 ${deletingTipo === t.id ? "text-red-300 animate-pulse" : "text-red-500 hover:text-red-700"}`} />
                </button>
              </div>
            </div>
          ))}
          {tipos.length === 0 && <p className="text-sm text-gray-500">No hay tipos registrados.</p>}
        </div>

        {/* Ajustes del tipo seleccionado */}
        {currentTipo && (
  <div className="mt-4 rounded-lg border bg-gray-50 p-4">
    <h4 className="text-sm font-medium mb-2">Ajustes del tipo</h4>
    <div className="grid gap-2 sm:grid-cols-2">
      {/* existentes */}
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={currentTipo.allowLaboratorio}
          onChange={(e) => toggleFlag("allowLaboratorio", e.target.checked)}
          disabled={loadingFlags[`${currentTipo.id}-allowLaboratorio`]}
          className="disabled:opacity-50 disabled:cursor-not-allowed"
        />
        <span className={loadingFlags[`${currentTipo.id}-allowLaboratorio`] ? "opacity-50" : ""}>
          {loadingFlags[`${currentTipo.id}-allowLaboratorio`] ? "Actualizando..." : "Permite laboratorio"}
        </span>
      </label>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={currentTipo.allowAula}
          onChange={(e) => toggleFlag("allowAula", e.target.checked)}
          disabled={loadingFlags[`${currentTipo.id}-allowAula`]}
          className="disabled:opacity-50 disabled:cursor-not-allowed"
        />
        <span className={loadingFlags[`${currentTipo.id}-allowAula`] ? "opacity-50" : ""}>
          {loadingFlags[`${currentTipo.id}-allowAula`] ? "Actualizando..." : "Permite aula"}
        </span>
      </label>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={currentTipo.allowSinUbicacion}
          onChange={(e) => toggleFlag("allowSinUbicacion", e.target.checked)}
          disabled={loadingFlags[`${currentTipo.id}-allowSinUbicacion`]}
          className="disabled:opacity-50 disabled:cursor-not-allowed"
        />
        <span className={loadingFlags[`${currentTipo.id}-allowSinUbicacion`] ? "opacity-50" : ""}>
          {loadingFlags[`${currentTipo.id}-allowSinUbicacion`] ? "Actualizando..." : "Permite sin ubicación"}
        </span>
      </label>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={currentTipo.allowRolDocente}
          onChange={(e) => toggleFlag("allowRolDocente", e.target.checked)}
          disabled={loadingFlags[`${currentTipo.id}-allowRolDocente`]}
          className="disabled:opacity-50 disabled:cursor-not-allowed"
        />
        <span className={loadingFlags[`${currentTipo.id}-allowRolDocente`] ? "opacity-50" : ""}>
          {loadingFlags[`${currentTipo.id}-allowRolDocente`] ? "Actualizando..." : "Permite marcar DOCENTE/ESTUDIANTE"}
        </span>
      </label>

      {/* 🔹 NUEVOS */}
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={(currentTipo.maxPorLaboratorio ?? null) === 1}
          onChange={(e) => setUnicoPorLaboratorio(e.target.checked)}
          disabled={loadingFlags[`${currentTipo.id}-maxPorLaboratorio`]}
          className="disabled:opacity-50 disabled:cursor-not-allowed"
        />
        <span className={loadingFlags[`${currentTipo.id}-maxPorLaboratorio`] ? "opacity-50" : ""}>
          {loadingFlags[`${currentTipo.id}-maxPorLaboratorio`] ? "Actualizando..." : "Único por laboratorio (máx. 1)"}
        </span>
      </label>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={(currentTipo.maxPorAula ?? null) === 1}
          onChange={(e) => setUnicoPorAula(e.target.checked)}
          disabled={loadingFlags[`${currentTipo.id}-maxPorAula`]}
          className="disabled:opacity-50 disabled:cursor-not-allowed"
        />
        <span className={loadingFlags[`${currentTipo.id}-maxPorAula`] ? "opacity-50" : ""}>
          {loadingFlags[`${currentTipo.id}-maxPorAula`] ? "Actualizando..." : "Único por aula (máx. 1)"}
        </span>
      </label>
    </div>
  </div>
)}

      </section>

      {/* Marcas y Modelos */}
      {tipoId && (
        <div className="grid md:grid-cols-2 gap-6">
          {/* Marcas */}
          <section className="bg-white rounded-xl shadow p-5">
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-medium text-gray-800 flex gap-2 items-center">
                <Laptop className="w-5 h-5 text-red-600" /> Marcas de {currentTipo?.nombre}
              </h2>
              <button onClick={() => setModal({ tipo: "marca" })} className={btnPrimary}>
                <Plus className="w-4 h-4" /> Nueva marca
              </button>
            </div>

            <ul className="flex flex-wrap gap-2 justify-center">
              {marcas.map((m) => (
                <li
                  key={m.id}
                  className={`${chipItemBase} ${marcaId === m.id ? chipItemActive : chipItemHover} ${W_TIPO_MARCA}`}
                  onClick={() => setMarcaId(m.id)}
                >
                  <span className="truncate min-w-0 flex-1" title={m.nombre}>
                    {m.nombre}
                  </span>
                  <div className="flex justify-end gap-2 w-12 shrink-0">
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        setModal({ tipo: "marca", data: m });
                      }}
                      disabled={deletingMarca === m.id}
                      className="disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      <Edit className="w-4 h-4 text-gray-500 hover:text-blue-600" />
                    </button>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeleteMarca(m.id);
                      }}
                      disabled={deletingMarca === m.id}
                      className="disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      <Trash2 className={`w-4 h-4 ${deletingMarca === m.id ? "text-red-300 animate-pulse" : "text-red-500 hover:text-red-700"}`} />
                    </button>
                  </div>
                </li>
              ))}
              {marcas.length === 0 && <p className="text-sm text-gray-500 px-1">No hay marcas.</p>}
            </ul>
          </section>

          {/* Modelos */}
          <section className="bg-white rounded-xl shadow p-5">
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-medium text-gray-800 flex gap-2 items-center">
                <Layers className="w-5 h-5 text-red-600" /> Modelos
              </h2>
              <button
                onClick={() => setModal({ tipo: "modelo" })}
                className={`${btnPrimary} disabled:opacity-60`}
                disabled={!marcaId}
              >
                <Plus className="w-4 h-4" /> Nuevo modelo
              </button>
            </div>

            {!marcaId ? (
              <p className="text-sm text-gray-500">Selecciona una marca para ver sus modelos.</p>
            ) : (
              <ul className="flex flex-wrap gap-2 justify-center">
                {modelos.map((m) => (
                  <li
                    key={m.id}
                    className={`${chipItemBase} ${
                      selectedModeloId === m.id ? chipItemActive : chipItemHover
                    } ${W_MODELO}`}
                    onClick={() => setSelectedModeloId(m.id)}
                  >
                    <span className="truncate min-w-0 flex-1" title={m.nombre}>
                      {m.nombre}
                    </span>
                    <div className="flex justify-end gap-2 w-12 shrink-0">
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          setModal({ tipo: "modelo", data: m });
                        }}
                        disabled={deletingModelo === m.id}
                        className="disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        <Edit className="w-4 h-4 text-gray-500 hover:text-blue-600" />
                      </button>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeleteModelo(m.id);
                        }}
                        disabled={deletingModelo === m.id}
                        className="disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        <Trash2 className={`w-4 h-4 ${deletingModelo === m.id ? "text-red-300 animate-pulse" : "text-red-500 hover:text-red-700"}`} />
                      </button>
                    </div>
                  </li>
                ))}
                {modelos.length === 0 && <p className="text-sm text-gray-500 px-1">No hay modelos.</p>}
              </ul>
            )}
          </section>
        </div>
      )}

      {/* MODAL */}
      {modal && (
        <ModalEditor
          title={`${modal.data ? "Editar" : "Nuevo"} ${
            modal.tipo === "tipo" ? "Tipo" : modal.tipo === "marca" ? "Marca" : "Modelo"
          }`}
          maxLength={modal.tipo === "modelo" ? 50 : 20}
          initialName={(modal.data as any)?.nombre}
          loading={loading}
          onCancel={() => setModal(null)}
          onSave={(nombre) => {
            const payload = { ...(modal.data || {}), nombre };
            if (modal.tipo === "tipo") handleSaveTipo(payload);
            else if (modal.tipo === "marca") handleSaveMarca(payload);
            else handleSaveModelo(payload);
          }}
        />
      )}
    </div>
  );
}
