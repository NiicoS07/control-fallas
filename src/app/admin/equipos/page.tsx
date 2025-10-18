"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Settings2, Trash2, RefreshCcw } from "lucide-react";

/* ---------- rutas ---------- */
const RUTA_GESTION_CATALOGO = "/admin/equipos/catalogo";
const RUTA_DADOS_BAJA = "/admin/equipos/baja";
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
    if (!tipoId) {
      showAlert("Falta tipo", "Selecciona un tipo de equipo.");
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
    <div className="p-6 space-y-6">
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
          <Link href={RUTA_GESTION_CATALOGO} className={btnPrimary}>
            <Settings2 className="w-4 h-4" />
            Gestor de catálogo
          </Link>

        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* ========== Registrar Lote (izquierda) ========== */}
        <section className="bg-white border rounded-xl p-5 shadow-sm">
          <h2 className="text-lg font-medium mb-4">Registrar lote</h2>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Tipo */}
            <div>
              <label className="block text-sm font-medium mb-1">Tipo</label>
              <select
                className="w-full border p-2 rounded"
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

            {/* Cantidad */}
            <div>
              <label className="block text-sm font-medium mb-1">Cantidad</label>
              <input
                type="number"
                min={1}
                className="w-full border p-2 rounded"
                value={cantidad}
                onChange={(e) => setCantidad(Number(e.target.value || 1))}
              />
              <div className="flex flex-wrap gap-2 mt-2 text-xs">
                {[1, 5, 10, 20, 32].map((n) => (
                  <button key={n} className="px-2 py-1 border rounded" onClick={() => setCantidad(n)}>
                    {n}
                  </button>
                ))}
              </div>
            </div>

            {/* Marca */}
            <div>
              <label className="block text-sm font-medium mb-1">Marca</label>
              <select
                className="w-full border p-2 rounded"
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
              <label className="block text-sm font-medium mb-1">Modelo</label>
              <select
                className="w-full border p-2 rounded"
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

            {/* Estado inicial + Rol (si aplica) */}
            <div>
              <label className="block text-sm font-medium mb-1">Estado inicial</label>
              <select className="w-full border p-2 rounded" value={estado} onChange={(e) => setEstado(e.target.value)}>
                {ESTADOS.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>

              {allowDocente ? (
                <label className="flex items-center gap-2 mt-2 text-sm">
                  <input
                    type="checkbox"
                    checked={rolDocente}
                    onChange={(e) => setRolDocente(e.target.checked)}
                    disabled={cantidad < 1}
                  />
                  {docenteLabel}
                </label>
              ) : (
                <p className="text-xs text-gray-500 mt-2">Este tipo no admite rol DOCENTE.</p>
              )}
            </div>

            {/* Ubicación (solo si ACTIVO) */}
            <div>
              <label className="block text-sm font-medium mb-1">Ubicación</label>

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
                    <div className="flex items-center gap-4 mb-2 text-sm">
                      <label className="inline-flex items-center gap-2">
                        <input
                          type="radio"
                          name="destino"
                          checked={destino === "LAB"}
                          onChange={() => {
                            setDestino("LAB");
                            setAulaId("");
                          }}
                          disabled={bloqueaUbicacionPorCantidad}
                        />
                        Laboratorio
                      </label>
                      <label className="inline-flex items-center gap-2">
                        <input
                          type="radio"
                          name="destino"
                          checked={destino === "AULA"}
                          onChange={() => {
                            setDestino("AULA");
                            setLaboratorioId("");
                          }}
                          disabled={bloqueaUbicacionPorCantidad}
                        />
                        Aula
                      </label>
                    </div>
                  ) : null}

                  {((allowLab && !allowAula) || destino === "LAB") && (
                    <select
                      className="w-full border p-2 rounded"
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
                  )}

                  {((allowAula && !allowLab) || destino === "AULA") && (
                    <select
                      className="w-full border p-2 rounded mt-2"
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
                  )}

                  {allowLab && allowAula && !bloqueaUbicacionPorCantidad && (
                    <p className="text-xs text-gray-500 mt-1">Elige uno. No se permite ambos a la vez.</p>
                  )}
                </>
              )}
            </div>
          </div>

          <div className="flex justify-end mt-5">
            <button disabled={loadingLote} onClick={registrarLote} className={`${btnPrimary} disabled:opacity-50 disabled:cursor-not-allowed`}>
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

          {/* Tabla estilo flowbite-like */}
          <div className="relative overflow-x-auto shadow-md sm:rounded-lg">
            {loadingList ? (
              <p className="p-4">Cargando...</p>
            ) : equiposFiltrados.length === 0 ? (
              <p className="p-4">No hay equipos que coincidan con el filtro.</p>
            ) : (
              <table className="w-full text-sm text-left text-gray-700">
                <thead className="text-xs text-gray-700 uppercase bg-gray-50">
                  <tr>
                    <th className="px-6 py-3">Código QR</th>
                    <th className="px-6 py-3">Tipo</th>
                    <th className="px-6 py-3">Marca</th>
                    <th className="px-6 py-3">Modelo</th>
                    <th className="px-6 py-3">Rol</th>
                    <th className="px-6 py-3">Estado</th>
                    <th className="px-6 py-3 text-right">Acciones</th>
                  </tr>
                </thead>
                <tbody>
                  {equiposFiltrados.map((e) => {
                    const tipoTxt = typeof e.tipo === "string" ? e.tipo : e.tipo?.nombre ?? "—";
                    return (
                      <tr key={e.id} className="bg-white border-b border-gray-200 hover:bg-gray-50">
                        <td className="px-6 py-4">{e.codigoQR ?? "—"}</td>
                        <td className="px-6 py-4">{tipoTxt}</td>
                        <td className="px-6 py-4">{e.marca?.nombre ?? "—"}</td>
                        <td className="px-6 py-4">{e.modelo?.nombre ?? "—"}</td>
                        <td className="px-6 py-4">{e.rol ?? "—"}</td>
                        <td className="px-6 py-4">{e.estado}</td>
                        <td className="px-6 py-4 text-right">
                          <button
                            className="px-2 py-1 text-sm border rounded mr-2 hover:bg-gray-50"
                            onClick={() => showAlert("Edición pendiente", "Pronto agregamos edición rápida aquí.")}
                          >
                            Editar
                          </button>
                          <button
                            className="px-2 py-1 text-sm border rounded text-red-600 hover:bg-red-50 disabled:opacity-50 disabled:cursor-not-allowed"
                            onClick={() => darDeBaja(e.id)}
                            disabled={givingDownId === e.id}
                          >
                            {givingDownId === e.id ? "Dando de baja..." : "Dar de baja"}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
            <p className="text-xs text-gray-500 p-3">
              Mostrando {equiposFiltrados.length} de {equipos.length}
            </p>
          </div>
        </section>
      </div>

      {/* pista del contexto actual */}
      {tipoNombre && (
        <p className="text-xs text-gray-500">
          Registrando para tipo: <span className="font-medium">{tipoNombre}</span>
          {marcaId ? ` · marca seleccionada: ${marcas.find((m) => m.id === marcaId)?.nombre}` : ""}
        </p>
      )}
    </div>
  );
}
