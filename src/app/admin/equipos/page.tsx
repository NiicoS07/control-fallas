"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Settings2, Trash2, RefreshCcw, Package, Hash, Tag, Cpu, Activity, MapPin, School, GraduationCap, Edit2, TrendingUp, QrCode } from "lucide-react";

/* ---------- rutas ---------- */
const RUTA_GESTION_CATALOGO = "/admin/equipos/catalogo";
const RUTA_DADOS_BAJA = "/admin/equipos/baja";
const RUTA_QR_EQUIPOS = "/admin/equipos/qr";
const API_LABS = "/api/laboratorios";
const API_AULAS = "/api/aulas";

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
  estado: string;
  descripcion?: string | null;
  rol?: string | null;
};

type Laboratorio = { id: number; nombre: string; numero?: string };
type Aula = { id: number; nombre: string; numero?: string };

const ESTADOS = ["INACTIVO", "ACTIVO", "FALLA_REPORTADA", "EN_REPARACION", "DADO_BAJA"] as const;

/* ---------- estilos ---------- */
const btnPrimary =
  "inline-flex items-center justify-center gap-2 h-9 px-3 rounded-lg bg-red-600 hover:bg-red-700 text-white text-sm font-medium shadow";
const btnGhost =
  "inline-flex items-center justify-center gap-2 h-9 px-3 rounded-lg border border-gray-300 hover:bg-gray-50 text-sm";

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

/* ================================================================== */

export default function GestionEquiposPage() {
  /* --------- list --------- */
  const [equipos, setEquipos] = useState<EquipoListado[]>([]);
  const [loadingList, setLoadingList] = useState(true);

  // Estado de loading para dar de baja
  const [givingDownId, setGivingDownId] = useState<number | null>(null);

  // Estados para edición
  const [editando, setEditando] = useState<EquipoListado | null>(null);
  const [editEstado, setEditEstado] = useState<string>("");
  const [editRol, setEditRol] = useState<string | null>(null);
  const [editDestino, setEditDestino] = useState<"LAB" | "AULA" | null>(null);
  const [editLaboratorioId, setEditLaboratorioId] = useState<number | "">("");
  const [editAulaId, setEditAulaId] = useState<number | "">("");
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
  const [estado, setEstado] = useState<string>("INACTIVO");
  const [rolDocente, setRolDocente] = useState<boolean>(false);

  // destino mutuamente excluyente (solo visible si estado === ACTIVO)
  const [destino, setDestino] = useState<"LAB" | "AULA" | null>(null);

  // ubicaciones (listas y selección)
  const [laboratorios, setLaboratorios] = useState<Laboratorio[]>([]);
  const [aulas, setAulas] = useState<Aula[]>([]);
  const [laboratorioId, setLaboratorioId] = useState<number | "">("");
  const [aulaId, setAulaId] = useState<number | "">("");
  const [cargandoLabs, setCargandoLabs] = useState(false);
  const [cargandoAulas, setCargandoAulas] = useState(false);

  const [loadingLote, setLoadingLote] = useState(false);

  /* --------- filtros listado --------- */
  const [q, setQ] = useState("");
  const [fTipoNombre, setFTipoNombre] = useState<string>("");
  const [fEstado, setFEstado] = useState<string>("");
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
    cargarUbicaciones();
  }, []);

  const cargarEquipos = async () => {
    setLoadingList(true);
    try {
      // Por defecto el backend NO devuelve DADO_BAJA (ver patch del endpoint abajo)
      const res = await fetch("/api/equipos_api", { cache: "no-store" });
      if (!res.ok) throw new Error(String(res.status));
      const data = (await res.json()) as EquipoListado[];
      setEquipos(data);
    } catch (e) {
      console.error("Error al obtener equipos:", e);
      setEquipos([]);
    } finally {
      setLoadingList(false);
    }
  };

  async function cargarTipos() {
    try {
      const arr = await fetch("/api/catalogo/tipos").then((r) => r.json());
      setTipos(arr);
      if (arr.length && !tipoId) setTipoId(arr[0].id);
    } catch {
      setTipos([]);
    }
  }

  async function cargarUbicaciones() {
    setCargandoLabs(true);
    setCargandoAulas(true);
    try {
      const [labsRes, aulasRes] = await Promise.allSettled([
        fetch(API_LABS, { cache: "no-store" }).then((r) => (r.ok ? r.json() : [])),
        fetch(API_AULAS, { cache: "no-store" }).then((r) => (r.ok ? r.json() : [])),
      ]);
      setLaboratorios(labsRes.status === "fulfilled" && Array.isArray(labsRes.value) ? labsRes.value : []);
      setAulas(aulasRes.status === "fulfilled" && Array.isArray(aulasRes.value) ? aulasRes.value : []);
    } catch {
      setLaboratorios([]);
      setAulas([]);
    } finally {
      setCargandoLabs(false);
      setCargandoAulas(false);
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
    fetch(`/api/catalogo/marcas?tipoId=${tipoId}`)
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
    fetch(`/api/catalogo/modelos?marcaId=${marcaId}&tipoId=${tipoId}`)
      .then((r) => r.json())
      .then((arr) => (Array.isArray(arr) ? setModelos(arr) : setModelos([])))
      .catch(() => setModelos([]));
  }, [marcaId, tipoId]);

  /* --------- permisos del tipo + saneo de estado --------- */
  const currentTipo = tipos.find((t) => t.id === tipoId);
  const allowDocente = !!currentTipo?.allowRolDocente;
  const allowLab = !!currentTipo?.allowLaboratorio;
  const allowAula = !!currentTipo?.allowAula;

  const unicoPorLab = (currentTipo?.maxPorLaboratorio ?? null) === 1;
  const unicoPorAula = (currentTipo?.maxPorAula ?? null) === 1;

  const showUbicacion = estado === "ACTIVO" && (allowLab || allowAula);

  // Bloqueo si tipo es único y cantidad > 1
  const bloqueaUbicacionPorCantidad =
    showUbicacion && cantidad > 1 && ((allowLab && unicoPorLab) || (allowAula && unicoPorAula));

  useEffect(() => {
    if (!allowDocente) setRolDocente(false);

    if (!showUbicacion || bloqueaUbicacionPorCantidad) {
      setDestino(null);
      setLaboratorioId("");
      setAulaId("");
    } else {
      if (allowLab && !allowAula) {
        setDestino("LAB");
        setAulaId("");
      } else if (!allowLab && allowAula) {
        setDestino("AULA");
        setLaboratorioId("");
      } else if (allowLab && allowAula && destino === null) {
        setLaboratorioId("");
        setAulaId("");
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tipoId, estado, allowDocente, allowLab, allowAula, showUbicacion, bloqueaUbicacionPorCantidad]);

  /* --------- registrar lote --------- */
  const registrarLote = async () => {
    // Validar tipo de equipo
    if (!tipoId) {
      showAlert("Falta tipo", "Selecciona un tipo de equipo.", "danger");
      return;
    }

    // Validar marca
    if (!marcaId) {
      showAlert("Falta marca", "Selecciona una marca para el equipo.", "danger");
      return;
    }

    // Validar modelo
    if (!modeloId) {
      showAlert("Falta modelo", "Selecciona un modelo para el equipo.", "danger");
      return;
    }

    // Validar cantidad
    if (cantidad < 1 || cantidad > 33) {
      showAlert("Cantidad inválida", "La cantidad debe ser entre 1 y 33 equipos.", "danger");
      return;
    }

    if (!Number.isInteger(cantidad)) {
      showAlert("Cantidad inválida", "La cantidad debe ser un número entero.", "danger");
      return;
    }

    setLoadingLote(true);

    const omitirUbicacion = bloqueaUbicacionPorCantidad;

    // Validaciones de ubicación (solo si no está bloqueada por cantidad)
    if (!omitirUbicacion && showUbicacion) {
      if (allowLab && allowAula && destino === null) {
        setLoadingLote(false);
        showAlert("Falta destino", "Elige si asignarás a Laboratorio o Aula.");
        return;
      }
      if (destino === "LAB" && laboratorioId === "") {
        setLoadingLote(false);
        showAlert("Falta laboratorio", "Selecciona un laboratorio.");
        return;
      }
      if (destino === "AULA" && aulaId === "") {
        setLoadingLote(false);
        showAlert("Falta aula", "Selecciona un aula.");
        return;
      }
    }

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
      estado,
      generarQR: true,
      ubicacion: {},
    };

    if (allowDocente && rolDocente) body.rolDocente = true;

    if (!omitirUbicacion && showUbicacion) {
      if (destino === "LAB" && laboratorioId !== "") body.ubicacion.laboratorioId = Number(laboratorioId);
      else if (destino === "AULA" && aulaId !== "") body.ubicacion.aulaId = Number(aulaId);
    }

    const res = await fetch("/api/equipos_api/lote", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });

    const data = await res.json().catch(() => ({}));

    if (res.ok) {
      showAlert("Lote registrado", `Se registraron ${cantidad} equipos.`, "success");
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
    setEditEstado(equipo.estado);
    setEditRol(equipo.rol || null);
    // Reset ubicación
    setEditDestino(null);
    setEditLaboratorioId("");
    setEditAulaId("");
  };

  /* --------- guardar edición --------- */
  const guardarEdicion = async () => {
    if (!editando) return;

    const tipoEquipo = tipos.find((t) => {
      const tipoTxt = typeof editando.tipo === "string" ? editando.tipo : editando.tipo?.nombre ?? "";
      return t.nombre === tipoTxt;
    });

    const allowDocente = !!tipoEquipo?.allowRolDocente;
    const allowLab = !!tipoEquipo?.allowLaboratorio;
    const allowAula = !!tipoEquipo?.allowAula;
    const showUbicacionEdit = editEstado === "ACTIVO" && (allowLab || allowAula);

    // Validar rol
    if (editRol && !allowDocente) {
      showAlert("Rol no permitido", "Este tipo de equipo no admite rol DOCENTE.", "danger");
      return;
    }

    // Validar ubicación si es ACTIVO
    if (showUbicacionEdit) {
      if (allowLab && allowAula && editDestino === null) {
        showAlert("Falta destino", "Elige si asignarás a Laboratorio o Aula.", "danger");
        return;
      }
      if (editDestino === "LAB" && editLaboratorioId === "") {
        showAlert("Falta laboratorio", "Selecciona un laboratorio.", "danger");
        return;
      }
      if (editDestino === "AULA" && editAulaId === "") {
        showAlert("Falta aula", "Selecciona un aula.", "danger");
        return;
      }
    }

    setSaving(true);
    try {
      const body: any = {
        estado: editEstado,
        rol: editRol || null,
      };

      // Solo agregar ubicación si el estado es ACTIVO
      if (showUbicacionEdit && editDestino) {
        body.ubicacion = {};
        if (editDestino === "LAB" && editLaboratorioId !== "") {
          body.ubicacion.laboratorioId = Number(editLaboratorioId);
        } else if (editDestino === "AULA" && editAulaId !== "") {
          body.ubicacion.aulaId = Number(editAulaId);
        }
      }

      const res = await fetch(`/api/equipos_api/${editando.id}`, {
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
        Podrás gestionar los dados de baja desde la vista dedicada.
      </p>,
      async () => {
        setConfirmOpen(false);
        setGivingDownId(id);
        try {
          const res = await fetch(`/api/equipos_api/${id}`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ estado: "DADO_BAJA" }),
          });
          if (res.ok) {
            showAlert("Equipo dado de baja", "Se actualizó el estado a dado de baja.", "success");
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
      if (fEstado && e.estado !== fEstado) return false;
      if (fRol && (fRol === "null" ? !!rolTxt : rolTxt !== fRol)) return false;

      if (!needle) return true;
      return [tipoTxt, marcaTxt, modeloTxt, rolTxt, e.estado, codigo].join(" ").toLowerCase().includes(needle);
    });
  }, [equipos, q, fTipoNombre, fEstado, fRol]);

  const limpiarFiltros = () => {
    setQ("");
    setFTipoNombre("");
    setFEstado("");
    setFRol("");
  };

  /* ========================== UI ========================== */
  const tipoNombre = currentTipo?.nombre ?? "";
  const docenteLabel = cantidad > 1 ? "Marcar el primero como DOCENTE" : "Marcar como DOCENTE";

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

      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <h1 className="text-2xl font-semibold">Gestión de Equipos</h1>
        <div className="flex gap-2">
          <Link href={RUTA_QR_EQUIPOS} className={btnPrimary}>
            <QrCode className="w-4 h-4" />
            Códigos QR
          </Link>
          <Link href={RUTA_GESTION_CATALOGO} className={btnPrimary}>
            <Settings2 className="w-4 h-4" />
            Gestor de catálogo
          </Link>

        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[480px_1fr] gap-4">
        {/* ========== Registrar Lote (izquierda) ========== */}
        <section className="bg-white border rounded-xl p-6 shadow-sm">
          <div className="flex items-center gap-2 mb-5">
            <Package className="w-5 h-5 text-red-600" />
            <h2 className="text-lg font-semibold">Registrar lote de equipos</h2>
          </div>

          <div className="space-y-4">
            {/* Tipo */}
            <div>
              <label className="flex items-center gap-2 text-sm font-medium mb-2 text-gray-700">
                <Cpu className="w-4 h-4 text-gray-500" />
                Tipo de equipo
              </label>
              <select
                className="w-full border border-gray-300 p-2.5 rounded-lg focus:ring-2 focus:ring-red-500 focus:border-red-500"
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

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {/* Marca */}
              <div>
                <label className="flex items-center gap-2 text-sm font-medium mb-2 text-gray-700">
                  <Tag className="w-4 h-4 text-gray-500" />
                  Marca
                </label>
                <select
                  className="w-full border border-gray-300 p-2.5 rounded-lg focus:ring-2 focus:ring-red-500 focus:border-red-500 disabled:bg-gray-100 disabled:cursor-not-allowed"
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
                <label className="flex items-center gap-2 text-sm font-medium mb-2 text-gray-700">
                  <Tag className="w-4 h-4 text-gray-500" />
                  Modelo
                </label>
                <select
                  className="w-full border border-gray-300 p-2.5 rounded-lg focus:ring-2 focus:ring-red-500 focus:border-red-500 disabled:bg-gray-100 disabled:cursor-not-allowed"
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
              <label className="flex items-center gap-2 text-sm font-medium mb-2 text-gray-700">
                <Hash className="w-4 h-4 text-gray-500" />
                Cantidad de equipos (máx. 33)
              </label>
              <input
                type="number"
                min={1}
                max={33}
                className="w-full border border-gray-300 p-2.5 rounded-lg focus:ring-2 focus:ring-red-500 focus:border-red-500"
                value={cantidad}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  if (val >= 1 && val <= 33) {
                    setCantidad(val);
                  } else if (e.target.value === "") {
                    setCantidad(1);
                  }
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
                    className="px-3 py-1 text-xs border border-gray-300 rounded-lg hover:bg-gray-50 hover:border-red-500 transition"
                    onClick={() => setCantidad(n)}
                  >
                    {n}
                  </button>
                ))}
              </div>
            </div>

            {/* Estado inicial + Rol (si aplica) */}
            <div>
              <label className="flex items-center gap-2 text-sm font-medium mb-2 text-gray-700">
                <Activity className="w-4 h-4 text-gray-500" />
                Estado inicial
              </label>
              <select className="w-full border border-gray-300 p-2.5 rounded-lg focus:ring-2 focus:ring-red-500 focus:border-red-500" value={estado} onChange={(e) => setEstado(e.target.value)}>
                {ESTADOS.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>

              {allowDocente ? (
                <label className="flex items-center gap-2 mt-3 text-sm cursor-pointer">
                  <input
                    type="checkbox"
                    checked={rolDocente}
                    onChange={(e) => setRolDocente(e.target.checked)}
                    disabled={cantidad < 1}
                    className="w-4 h-4 text-red-600 rounded focus:ring-red-500"
                  />
                  <GraduationCap className="w-4 h-4 text-gray-500" />
                  <span className="text-gray-700">{docenteLabel}</span>
                </label>
              ) : (
                <div className="flex items-center gap-2 mt-3 text-xs text-gray-500">
                  <GraduationCap className="w-4 h-4" />
                  <span>Este tipo no admite rol DOCENTE</span>
                </div>
              )}
            </div>

            {/* Ubicación (solo si ACTIVO) */}
            <div className="border-t pt-4">
              <label className="flex items-center gap-2 text-sm font-medium mb-2 text-gray-700">
                <MapPin className="w-4 h-4 text-gray-500" />
                Ubicación
              </label>

              {!showUbicacion ? (
                <p className="text-xs text-gray-500">
                  {estado !== "ACTIVO"
                    ? "Solo se asigna ubicación cuando el estado inicial es ACTIVO."
                    : "Este tipo se registra sin ubicación."}
                </p>
              ) : (
                <>
                  {bloqueaUbicacionPorCantidad && (
                    <p className="text-xs text-amber-600 mb-2">
                      Este tipo permite máximo 1 por{" "}
                      {unicoPorLab && unicoPorAula ? "laboratorio o aula" : unicoPorLab ? "laboratorio" : "aula"}.
                      Como estás registrando <b>más de 1</b>, no puedes pre-asignar ubicación en el lote. Registra de a{" "}
                      <b>1</b> para asignar sala/lab.
                    </p>
                  )}

                  {allowLab && allowAula ? (
                    <div className="flex items-center gap-4 mb-3 text-sm">
                      <label className="inline-flex items-center gap-2 cursor-pointer">
                        <input
                          type="radio"
                          name="destino"
                          checked={destino === "LAB"}
                          onChange={() => {
                            setDestino("LAB");
                            setAulaId("");
                          }}
                          disabled={bloqueaUbicacionPorCantidad}
                          className="w-4 h-4 text-red-600 focus:ring-red-500"
                        />
                        <School className="w-4 h-4 text-gray-500" />
                        Laboratorio
                      </label>
                      <label className="inline-flex items-center gap-2 cursor-pointer">
                        <input
                          type="radio"
                          name="destino"
                          checked={destino === "AULA"}
                          onChange={() => {
                            setDestino("AULA");
                            setLaboratorioId("");
                          }}
                          disabled={bloqueaUbicacionPorCantidad}
                          className="w-4 h-4 text-red-600 focus:ring-red-500"
                        />
                        <GraduationCap className="w-4 h-4 text-gray-500" />
                        Aula
                      </label>
                    </div>
                  ) : null}

                  {((allowLab && !allowAula) || destino === "LAB") && (
                    <div className="relative">
                      <School className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 pointer-events-none" />
                      <select
                        className="w-full border border-gray-300 p-2.5 pl-10 rounded-lg focus:ring-2 focus:ring-red-500 focus:border-red-500 disabled:bg-gray-100 disabled:cursor-not-allowed"
                        value={laboratorioId}
                        onChange={(e) => {
                          const val = e.target.value ? Number(e.target.value) : "";
                          setLaboratorioId(val);
                          setAulaId("");
                          if (destino !== "LAB") setDestino("LAB");
                        }}
                        disabled={cargandoLabs || laboratorios.length === 0 || bloqueaUbicacionPorCantidad}
                      >
                        <option value="">{cargandoLabs ? "Cargando laboratorios..." : "(elige laboratorio)"}</option>
                        {laboratorios.map((l) => (
                          <option key={l.id} value={l.id}>
                            {l.numero ? `Lab ${l.numero} — ${l.nombre}` : l.nombre}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  {((allowAula && !allowLab) || destino === "AULA") && (
                    <div className="relative mt-2">
                      <GraduationCap className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 pointer-events-none" />
                      <select
                        className="w-full border border-gray-300 p-2.5 pl-10 rounded-lg focus:ring-2 focus:ring-red-500 focus:border-red-500 disabled:bg-gray-100 disabled:cursor-not-allowed"
                        value={aulaId}
                        onChange={(e) => {
                          const val = e.target.value ? Number(e.target.value) : "";
                          setAulaId(val);
                          setLaboratorioId("");
                          if (destino !== "AULA") setDestino("AULA");
                        }}
                        disabled={cargandoAulas || aulas.length === 0 || bloqueaUbicacionPorCantidad}
                      >
                        <option value="">{cargandoAulas ? "Cargando aulas..." : "(elige aula)"}</option>
                        {aulas.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.numero ? `Aula ${a.numero} — ${a.nombre}` : a.nombre}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  {allowLab && allowAula && !bloqueaUbicacionPorCantidad && (
                    <p className="text-xs text-gray-500 mt-1">Elige uno. No se permite ambos a la vez.</p>
                  )}
                </>
              )}
            </div>
          </div>

          <div className="flex justify-end mt-6 pt-4 border-t">
            <button disabled={loadingLote} onClick={registrarLote} className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-lg bg-red-600 hover:bg-red-700 text-white font-medium shadow-md hover:shadow-lg transition disabled:opacity-50 disabled:cursor-not-allowed">
              <TrendingUp className="w-4 h-4" />
              {loadingLote ? "Registrando..." : "Registrar lote"}
            </button>
          </div>
        </section>

        {/* ========== Listado (derecha) ========== */}
        <section className="bg-white border rounded-xl p-5 shadow-sm">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-lg font-medium">Equipos registrados</h2>
            <div className="flex gap-2">


<div className="flex gap-2">
<Link href={RUTA_DADOS_BAJA} className={btnGhost}>
  <Trash2 className="w-5 h-5 md:w-4 md:h-4" />
  Dados de baja
</Link>


  <button onClick={cargarEquipos} className={`${btnGhost} disabled:opacity-50 disabled:cursor-not-allowed`} disabled={loadingList}>
    <RefreshCcw className={`w-4 h-4 ${loadingList ? "animate-spin" : ""}`} />
    <span className="hidden sm:inline">{loadingList ? "Actualizando..." : "Actualizar"}</span>
  </button>
</div>


            </div>
          </div>

          {/* Filtros */}
          <div className="flex flex-col md:flex-row md:items-end gap-3 mb-4">
            <div className="flex-1">
              <label className="block text-sm font-medium mb-1">Buscar</label>
              <input
                className="w-full border p-2 rounded"
                placeholder="Código, tipo, marca, modelo, rol..."
                value={q}
                onChange={(e) => setQ(e.target.value)}
              />
            </div>

            <div>
              <label className="block text-sm font-medium mb-1">Tipo</label>
              <select className="w-full border p-2 rounded" value={fTipoNombre} onChange={(e) => setFTipoNombre(e.target.value)}>
                <option value="">(todos)</option>
                {tipos.map((t) => (
                  <option key={t.id} value={t.nombre}>
                    {t.nombre}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-sm font-medium mb-1">Estado</label>
              <select className="w-full border p-2 rounded" value={fEstado} onChange={(e) => setFEstado(e.target.value)}>
                <option value="">(todos)</option>
                {ESTADOS.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-sm font-medium mb-1">Rol</label>
              <select className="w-full border p-2 rounded" value={fRol} onChange={(e) => setFRol(e.target.value)}>
                <option value="">(todos)</option>
                <option value="DOCENTE">DOCENTE</option>
                <option value="ESTUDIANTE">ESTUDIANTE</option>
                <option value="null">(sin rol)</option>
              </select>
            </div>

            <div>
              <button onClick={limpiarFiltros} className={btnGhost}>
                Limpiar filtros
              </button>
            </div>
          </div>

          {/* Vista móvil - Cards */}
          <div className="md:hidden space-y-3">
            {loadingList ? (
              <div className="flex items-center justify-center py-8 text-gray-500">
                <RefreshCcw className="w-5 h-5 animate-spin mr-2" />
                Cargando...
              </div>
            ) : equiposFiltrados.length === 0 ? (
              <div className="text-center py-8 text-gray-500 text-sm">
                No hay equipos que coincidan con el filtro.
              </div>
            ) : (
              equiposFiltrados.map((e) => {
                const tipoTxt = typeof e.tipo === "string" ? e.tipo : e.tipo?.nombre ?? "—";
                return (
                  <div key={e.id} className="bg-gray-50 rounded-lg p-4 border border-gray-200">
                    <div className="space-y-3">
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <p className="text-xs text-gray-500 font-medium">Código QR</p>
                          <p className="text-sm font-semibold">{e.codigoQR ?? "—"}</p>
                        </div>
                        <div>
                          <p className="text-xs text-gray-500 font-medium">Estado</p>
                          <p className="text-sm font-semibold">{e.estado}</p>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <p className="text-xs text-gray-500 font-medium">Tipo</p>
                          <p className="text-sm">{tipoTxt}</p>
                        </div>
                        <div>
                          <p className="text-xs text-gray-500 font-medium">Marca</p>
                          <p className="text-sm">{e.marca?.nombre ?? "—"}</p>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <p className="text-xs text-gray-500 font-medium">Modelo</p>
                          <p className="text-sm">{e.modelo?.nombre ?? "—"}</p>
                        </div>
                        <div>
                          <p className="text-xs text-gray-500 font-medium">Rol</p>
                          <p className="text-sm">{e.rol ?? "—"}</p>
                        </div>
                      </div>

                      <div className="pt-3 border-t flex flex-col gap-2">
                        <button
                          className="w-full px-3 py-2 text-sm bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-medium inline-flex items-center justify-center gap-2"
                          onClick={() => abrirEdicion(e)}
                        >
                          <Edit2 className="w-4 h-4" />
                          Editar
                        </button>
                        <button
                          className="w-full px-3 py-2 text-sm bg-red-600 hover:bg-red-700 text-white rounded-lg font-medium inline-flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                          onClick={() => darDeBaja(e.id)}
                          disabled={givingDownId === e.id}
                        >
                          <Trash2 className="w-4 h-4" />
                          {givingDownId === e.id ? "Dando de baja..." : "Dar de baja"}
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
            <p className="text-xs text-gray-500 text-center py-3">
              Mostrando {equiposFiltrados.length} de {equipos.length}
            </p>
          </div>

          {/* Vista desktop/tablet - Tabla */}
          <div className="hidden md:block rounded-xl ring-1 ring-inset ring-gray-200 shadow-md overflow-hidden">
            {loadingList ? (
              <div className="flex items-center justify-center py-8 text-gray-500">
                <RefreshCcw className="w-5 h-5 animate-spin mr-2" />
                Cargando...
              </div>
            ) : equiposFiltrados.length === 0 ? (
              <div className="p-8 bg-white text-center">
                <p className="text-sm text-gray-600">No hay equipos que coincidan con el filtro.</p>
              </div>
            ) : (
              <>
                {/* Encabezado con fondo rojo */}
                <div className="overflow-x-auto x-scroll rounded-t-xl bg-red-600">
                  <table className="w-full text-sm">
                    <thead className="text-white">
                      <tr>
                        <th className="px-4 py-3 font-semibold text-left whitespace-nowrap">Código QR</th>
                        <th className="px-4 py-3 font-semibold text-left whitespace-nowrap">Tipo</th>
                        <th className="px-4 py-3 font-semibold text-left whitespace-nowrap">Marca</th>
                        <th className="px-4 py-3 font-semibold text-left whitespace-nowrap">Modelo</th>
                        <th className="px-4 py-3 font-semibold text-left whitespace-nowrap">Rol</th>
                        <th className="px-4 py-3 font-semibold text-left whitespace-nowrap">Estado</th>
                        <th className="px-4 py-3 font-semibold text-center whitespace-nowrap">Acciones</th>
                      </tr>
                    </thead>
                  </table>
                </div>

                {/* Cuerpo blanco */}
                <div className="overflow-x-auto x-scroll bg-white rounded-b-xl">
                  <table className="w-full text-sm">
                    <tbody>
                      {equiposFiltrados.map((e, idx) => {
                        const tipoTxt = typeof e.tipo === "string" ? e.tipo : e.tipo?.nombre ?? "—";
                        return (
                          <tr
                            key={e.id}
                            className={`border-b border-gray-200 hover:bg-gray-50 transition ${
                              idx % 2 === 0 ? "bg-white" : "bg-gray-50/50"
                            }`}
                          >
                            <td className="px-4 py-3 font-medium">{e.codigoQR ?? "—"}</td>
                            <td className="px-4 py-3">{tipoTxt}</td>
                            <td className="px-4 py-3">{e.marca?.nombre ?? "—"}</td>
                            <td className="px-4 py-3">{e.modelo?.nombre ?? "—"}</td>
                            <td className="px-4 py-3">{e.rol ?? "—"}</td>
                            <td className="px-4 py-3">{e.estado}</td>
                            <td className="px-4 py-3 text-center">
                              <div className="flex gap-2 justify-center items-center flex-wrap">
                                <button
                                  className="text-blue-600 hover:text-blue-800 text-sm font-medium inline-flex items-center gap-1"
                                  onClick={() => abrirEdicion(e)}
                                >
                                  <Edit2 className="w-4 h-4" />
                                  Editar
                                </button>
                                <button
                                  className="text-red-600 hover:text-red-800 text-sm font-medium inline-flex items-center gap-1 disabled:opacity-50 disabled:cursor-not-allowed"
                                  onClick={() => darDeBaja(e.id)}
                                  disabled={givingDownId === e.id}
                                >
                                  <Trash2 className="w-4 h-4" />
                                  {givingDownId === e.id ? "Dando de baja..." : "Dar de baja"}
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )}
            <p className="text-xs text-gray-500 p-3">
              Mostrando {equiposFiltrados.length} de {equipos.length}
            </p>
          </div>

          {/* Scrollbar styling */}
          <style jsx>{`
            .x-scroll {
              -webkit-overflow-scrolling: touch;
              overscroll-behavior-x: contain;
              scrollbar-gutter: stable;
            }
            .x-scroll::-webkit-scrollbar {
              height: 8px;
            }
            .x-scroll::-webkit-scrollbar-thumb {
              background-color: #d1d5db;
              border-radius: 9999px;
            }
            .x-scroll::-webkit-scrollbar-thumb:hover {
              background-color: #9ca3af;
            }
          `}</style>
        </section>
      </div>

      {/* pista del contexto actual */}
      {tipoNombre && (
        <p className="text-xs text-gray-500">
          Registrando para tipo: <span className="font-medium">{tipoNombre}</span>
          {marcaId ? ` · marca seleccionada: ${marcas.find((m) => m.id === marcaId)?.nombre}` : ""}
        </p>
      )}

      {/* Modal de edición */}
      {editando && (() => {
        const tipoTxt = typeof editando.tipo === "string" ? editando.tipo : editando.tipo?.nombre ?? "";
        const tipoEquipo = tipos.find((t) => t.nombre === tipoTxt);
        const allowDocente = !!tipoEquipo?.allowRolDocente;
        const allowLab = !!tipoEquipo?.allowLaboratorio;
        const allowAula = !!tipoEquipo?.allowAula;
        const showUbicacionEdit = editEstado === "ACTIVO" && (allowLab || allowAula);

        return (
          <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4">
            <div className="w-full max-w-2xl rounded-xl bg-white shadow-lg max-h-[90vh] overflow-y-auto">
              <div className="border-b px-5 py-4">
                <h3 className="text-lg font-semibold">Editar equipo</h3>
                <p className="text-sm text-gray-600 mt-1">
                  {editando.codigoQR ? `Código: ${editando.codigoQR}` : `ID: ${editando.id}`} • Tipo: {tipoTxt}
                </p>
              </div>

              <div className="px-5 py-4 space-y-4">
                {/* Estado */}
                <div>
                  <label className="flex items-center gap-2 text-sm font-medium mb-2 text-gray-700">
                    <Activity className="w-4 h-4 text-gray-500" />
                    Estado
                  </label>
                  <select
                    className="w-full border border-gray-300 p-2.5 rounded-lg focus:ring-2 focus:ring-red-500 focus:border-red-500"
                    value={editEstado}
                    onChange={(e) => setEditEstado(e.target.value)}
                  >
                    {ESTADOS.filter(s => s !== "DADO_BAJA").map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Rol (si el tipo lo permite) */}
                {allowDocente && (
                  <div>
                    <label className="flex items-center gap-2 text-sm font-medium mb-2 text-gray-700">
                      <GraduationCap className="w-4 h-4 text-gray-500" />
                      Rol
                    </label>
                    <select
                      className="w-full border border-gray-300 p-2.5 rounded-lg focus:ring-2 focus:ring-red-500 focus:border-red-500"
                      value={editRol || ""}
                      onChange={(e) => setEditRol(e.target.value || null)}
                    >
                      <option value="">(sin rol)</option>
                      <option value="DOCENTE">DOCENTE</option>
                      <option value="ESTUDIANTE">ESTUDIANTE</option>
                    </select>
                  </div>
                )}

                {/* Ubicación (solo si estado es ACTIVO) */}
                {showUbicacionEdit && (
                  <div className="border-t pt-4">
                    <label className="flex items-center gap-2 text-sm font-medium mb-2 text-gray-700">
                      <MapPin className="w-4 h-4 text-gray-500" />
                      Ubicación
                    </label>

                    {allowLab && allowAula ? (
                      <div className="flex items-center gap-4 mb-3 text-sm">
                        <label className="inline-flex items-center gap-2 cursor-pointer">
                          <input
                            type="radio"
                            name="editDestino"
                            checked={editDestino === "LAB"}
                            onChange={() => {
                              setEditDestino("LAB");
                              setEditAulaId("");
                            }}
                            className="w-4 h-4 text-red-600 focus:ring-red-500"
                          />
                          <School className="w-4 h-4 text-gray-500" />
                          Laboratorio
                        </label>
                        <label className="inline-flex items-center gap-2 cursor-pointer">
                          <input
                            type="radio"
                            name="editDestino"
                            checked={editDestino === "AULA"}
                            onChange={() => {
                              setEditDestino("AULA");
                              setEditLaboratorioId("");
                            }}
                            className="w-4 h-4 text-red-600 focus:ring-red-500"
                          />
                          <GraduationCap className="w-4 h-4 text-gray-500" />
                          Aula
                        </label>
                      </div>
                    ) : null}

                    {((allowLab && !allowAula) || editDestino === "LAB") && (
                      <div className="relative">
                        <School className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 pointer-events-none" />
                        <select
                          className="w-full border border-gray-300 p-2.5 pl-10 rounded-lg focus:ring-2 focus:ring-red-500 focus:border-red-500"
                          value={editLaboratorioId}
                          onChange={(e) => {
                            const val = e.target.value ? Number(e.target.value) : "";
                            setEditLaboratorioId(val);
                            setEditAulaId("");
                            if (editDestino !== "LAB") setEditDestino("LAB");
                          }}
                        >
                          <option value="">(elige laboratorio)</option>
                          {laboratorios.map((l) => (
                            <option key={l.id} value={l.id}>
                              {l.numero ? `Lab ${l.numero} — ${l.nombre}` : l.nombre}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    {((allowAula && !allowLab) || editDestino === "AULA") && (
                      <div className="relative mt-2">
                        <GraduationCap className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 pointer-events-none" />
                        <select
                          className="w-full border border-gray-300 p-2.5 pl-10 rounded-lg focus:ring-2 focus:ring-red-500 focus:border-red-500"
                          value={editAulaId}
                          onChange={(e) => {
                            const val = e.target.value ? Number(e.target.value) : "";
                            setEditAulaId(val);
                            setEditLaboratorioId("");
                            if (editDestino !== "AULA") setEditDestino("AULA");
                          }}
                        >
                          <option value="">(elige aula)</option>
                          {aulas.map((a) => (
                            <option key={a.id} value={a.id}>
                              {a.numero ? `Aula ${a.numero} — ${a.nombre}` : a.nombre}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    {allowLab && allowAula && (
                      <p className="text-xs text-gray-500 mt-2">Selecciona Laboratorio o Aula (no ambos).</p>
                    )}
                  </div>
                )}

                {!showUbicacionEdit && editEstado !== "ACTIVO" && (
                  <div className="flex items-center gap-2 p-3 bg-blue-50 border border-blue-200 rounded-lg">
                    <MapPin className="w-4 h-4 text-blue-600" />
                    <p className="text-xs text-blue-700">
                      La ubicación solo se asigna cuando el estado es ACTIVO
                    </p>
                  </div>
                )}
              </div>

              <div className="flex items-center justify-end gap-2 px-5 py-4 border-t">
                <button
                  onClick={() => setEditando(null)}
                  className="h-9 rounded-lg border px-4 text-sm hover:bg-gray-50"
                  disabled={saving}
                >
                  Cancelar
                </button>
                <button
                  onClick={guardarEdicion}
                  className="h-9 rounded-lg px-4 text-sm text-white bg-red-600 hover:bg-red-700 disabled:opacity-50 disabled:cursor-not-allowed"
                  disabled={saving}
                >
                  {saving ? "Guardando..." : "Guardar cambios"}
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
