"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  CalendarDays,
  MapPin,
  Pencil,
  Trash2,
  UserRound,
} from "lucide-react";
import { toast } from "sonner";
import MiniPlano from "@/components/laboratorios/MiniPlano";
import {
  EditarMantencionDialog,
  type Registro,
} from "@/app/mantenciones/EditarMantencionDialog";
import { apiFetch } from "@/lib/api/client";
import { derivarUbicacionEquipo, type MiniPlanoEquipo } from "@/lib/miniplano";
import { claseLabel, formatFechaHora } from "@/lib/mantenciones";
import { cargarOpcionesMantenciones } from "@/lib/mantenciones/cargas";

type EquipoDetalle = NonNullable<Registro["equipo"]> & {
  tipo?: { id: number; nombre: string; icono?: string | null } | null;
  estadoOperativo?: string;
  estadoTecnico?: string;
};

type RegistroRelacionado = {
  id: number;
  equipoId: number | null;
  laboratorioId: number;
  clase: Registro["clase"];
  fechaRealizacion: string;
  categoria: { nombre: string };
};

type DetalleMantencion = Omit<Registro, "equipo" | "laboratorio"> & {
  equipoId: number | null;
  laboratorioId: number;
  equipo: EquipoDetalle | null;
  laboratorio: Registro["laboratorio"] & {
    layoutJson: unknown;
    equipos: MiniPlanoEquipo[];
  };
  autorRol: string | null;
  puedeEditar: boolean;
  equiposResaltados: number[];
  relacionadas: RegistroRelacionado[];
  ticket: {
    id: number;
    titulo: string;
    tipo: string;
    mantencionProgramada: boolean;
  } | null;
};

type OpcionesEdicion = {
  categorias: Array<{ id: number; nombre: string }>;
  laboratorios: Array<{ id: number; nombre: string; numero?: string | null }>;
};

const cardClass =
  "rounded-xl border border-gray-200 bg-white p-5 dark:border-zinc-700 dark:bg-zinc-800 sm:p-6";

function nombreRol(rol: string | null): string {
  if (rol === "ADMIN") return "Administrador";
  if (rol === "SOPORTE_TECNICO") return "Soporte técnico";
  return "Usuario";
}

function nombreEquipo(equipo: EquipoDetalle): string {
  const partes = [
    equipo.tipo?.nombre,
    equipo.marca?.nombre,
    equipo.modelo?.nombre,
  ].filter(Boolean);
  return partes.join(" ") || `Equipo ${equipo.id}`;
}

function SkeletonDetalle() {
  return (
    <main
      className="mx-auto max-w-7xl space-y-6 p-4 sm:p-6"
      aria-busy="true"
      aria-label="Cargando detalle"
    >
      <div className="h-5 w-44 animate-pulse rounded bg-gray-200 dark:bg-zinc-700" />
      <div className="h-28 animate-pulse rounded-xl bg-gray-100 dark:bg-zinc-800" />
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.2fr)_minmax(320px,0.8fr)]">
        <div className="h-52 animate-pulse rounded-xl bg-gray-100 dark:bg-zinc-800" />
        <div className="h-80 animate-pulse rounded-xl bg-gray-100 dark:bg-zinc-800" />
      </div>
    </main>
  );
}

function ChipsRegistro({ registro }: { registro: DetalleMantencion }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="rounded-full bg-[var(--brand-primary)]/10 px-3 py-1 text-sm font-medium text-[var(--brand-primary)]">
        {claseLabel(registro.clase)}
      </span>
      <span className="inline-flex items-center gap-1 rounded-full bg-gray-100 px-3 py-1 text-sm text-gray-700 dark:bg-zinc-700 dark:text-gray-200">
        <CalendarDays aria-hidden="true" className="h-4 w-4" />
        {formatFechaHora(registro.fechaRealizacion)}
      </span>
    </div>
  );
}

function OrigenRegistro({ registro }: { registro: DetalleMantencion }) {
  if (!registro.ticket) return null;
  const href = registro.ticket.mantencionProgramada
    ? `/mantenciones/programadas/${registro.ticket.id}`
    : `/tickets/${registro.ticket.id}`;
  const etiqueta = registro.ticket.mantencionProgramada
    ? "Mantención programada"
    : "Ticket de origen";

  return (
    <section className={cardClass} aria-labelledby="origen-heading">
      <h2 id="origen-heading" className="text-lg font-semibold">
        Origen
      </h2>
      <Link
        href={href}
        className="mt-3 block rounded-lg border border-gray-200 p-3 text-sm transition-colors hover:border-[var(--brand-primary)]/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-primary)] dark:border-zinc-700"
      >
        <span className="block text-xs text-gray-500 dark:text-gray-400">
          {etiqueta}
        </span>
        <span className="mt-1 block font-medium">
          {registro.ticket.titulo} · #{registro.ticket.id}
        </span>
      </Link>
    </section>
  );
}

function UbicacionMantencion({ registro }: { registro: DetalleMantencion }) {
  const laboratorio = registro.laboratorio;
  const equipo = registro.equipo;
  const equiposResaltados = useMemo(
    () => registro.equiposResaltados,
    [registro.equiposResaltados],
  );
  const equipoId = registro.equipoId;
  const ubicacion = equipo
    ? derivarUbicacionEquipo(laboratorio.layoutJson, equipo.id)
    : null;
  const nombreLaboratorio = `${laboratorio.nombre}${laboratorio.numero ? ` · ${laboratorio.numero}` : ""}`;
  const enlacePlano = equipo
    ? `/laboratorios/${laboratorio.id}?equipo=${equipo.id}&marca=info`
    : `/laboratorios/${laboratorio.id}`;

  return (
    <section className={cardClass} aria-labelledby="ubicacion-heading">
      <h2 id="ubicacion-heading" className="text-lg font-semibold">
        Ubicación y equipos
      </h2>
      <Link
        href={`/laboratorios/${laboratorio.id}`}
        className="mt-2 inline-flex items-center gap-2 font-medium text-gray-900 hover:underline dark:text-white"
      >
        <MapPin aria-hidden="true" className="h-4 w-4 text-gray-500" />
        {nombreLaboratorio}
      </Link>

      {equipoId === null ? (
        <p className="mt-3 rounded-lg bg-gray-50 p-3 text-sm text-gray-700 dark:bg-zinc-900 dark:text-gray-200">
          Toda la sala: {laboratorio.equipos.length} {laboratorio.equipos.length === 1 ? "equipo" : "equipos"}
        </p>
      ) : equipo ? (
        <div className="mt-4 space-y-3">
          <div className="rounded-lg border border-gray-200 p-3 dark:border-zinc-700">
            <p className="font-medium">{nombreEquipo(equipo)}</p>
            <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
              {equipo.codigoQR || "Sin código"}
            </p>
            {ubicacion ? (
              <p className="mt-2 text-sm text-gray-600 dark:text-gray-300">
                Fila {ubicacion.fila}, posición {ubicacion.posicion}
              </p>
            ) : (
              <p className="mt-2 text-sm text-gray-500 dark:text-gray-400">
                Este equipo no aparece en el plano.
              </p>
            )}
            <div className="mt-3 flex flex-wrap gap-3 text-sm">
              <Link
                href={`/equipos/detalle/${equipo.id}`}
                className="font-medium text-[var(--brand-primary)] hover:underline"
              >
                Ver equipo
              </Link>
              <Link
                href={enlacePlano}
                className="font-medium text-[var(--brand-primary)] hover:underline"
              >
                Ver en el laboratorio
              </Link>
            </div>
          </div>
        </div>
      ) : (
        <p className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
          El equipo #{equipoId} asociado a este registro ya no está disponible.
        </p>
      )}

      {laboratorio.layoutJson ? (
        <div className="mt-5">
          <MiniPlano
            laboratorio={{ ...laboratorio, equipos: laboratorio.equipos }}
            modo="ver"
            equiposResaltados={equiposResaltados}
            tamano="grande"
            tonoResaltado="primario"
            etiquetaAccesible={`Plano de ${nombreLaboratorio} con ${equiposResaltados.length} equipos de esta mantención resaltados`}
          />
        </div>
      ) : (
        <p className="mt-4 rounded-lg border border-dashed border-gray-300 p-4 text-sm text-gray-500 dark:border-zinc-700 dark:text-gray-400">
          Este laboratorio no tiene un plano disponible.
        </p>
      )}
    </section>
  );
}

function OtrasMantenciones({ registro }: { registro: DetalleMantencion }) {
  return (
    <section className={cardClass} aria-labelledby="otras-mantenciones-heading">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="otras-mantenciones-heading" className="text-lg font-semibold">
          Otras mantenciones
        </h2>
        <Link
          href="/mantenciones"
          className="text-sm font-medium text-[var(--brand-primary)] hover:underline"
        >
          Ver todas en el panel
        </Link>
      </div>
      <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
        {registro.equipoId !== null
          ? `Historial de ${registro.equipo ? nombreEquipo(registro.equipo) : `equipo #${registro.equipoId}`}`
          : `Historial de ${registro.laboratorio.nombre}`}
      </p>
      {registro.relacionadas.length ? (
        <ul className="mt-4 divide-y divide-gray-200 dark:divide-zinc-700">
          {registro.relacionadas.map((relacionada) => (
            <li key={relacionada.id}>
              <Link
                href={`/mantenciones/${relacionada.id}`}
                className="block rounded-lg px-3 py-3 transition-colors hover:bg-gray-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-primary)] dark:hover:bg-zinc-700/50"
              >
                <span className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium">
                    {relacionada.categoria.nombre}
                  </span>
                  <span className="text-xs text-gray-500 dark:text-gray-400">
                    {formatFechaHora(relacionada.fechaRealizacion)}
                  </span>
                </span>
                <span className="mt-1 block text-sm text-gray-600 dark:text-gray-300">
                  {claseLabel(relacionada.clase)}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-4 rounded-lg bg-gray-50 p-3 text-sm text-gray-500 dark:bg-zinc-900 dark:text-gray-400">
          No hay otras mantenciones relacionadas.
        </p>
      )}
    </section>
  );
}

export default function DetalleMantencionPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [registro, setRegistro] = useState<DetalleMantencion | null>(null);
  const [estadoCarga, setEstadoCarga] = useState<
    "cargando" | "listo" | "sin-permiso" | "no-encontrado" | "error"
  >("cargando");
  const [editando, setEditando] = useState(false);
  const [opciones, setOpciones] = useState<OpcionesEdicion>({
    categorias: [],
    laboratorios: [],
  });
  const [opcionesCargando, setOpcionesCargando] = useState(false);
  const [confirmarBorrado, setConfirmarBorrado] = useState(false);
  const [borrando, setBorrando] = useState(false);

  const cargarDetalle = useCallback(async () => {
    setEstadoCarga("cargando");
    try {
      const response = await apiFetch(`/api/mantenciones/${id}`, {
        cache: "no-store",
      });
      if (response.status === 403) {
        setEstadoCarga("sin-permiso");
        return;
      }
      if (response.status === 404) {
        setEstadoCarga("no-encontrado");
        return;
      }
      if (!response.ok) throw new Error("No se pudo cargar el registro");
      const data = (await response.json()) as DetalleMantencion;
      setRegistro(data);
      setEstadoCarga("listo");
    } catch {
      setEstadoCarga("error");
    }
  }, [id]);

  useEffect(() => {
    void cargarDetalle();
  }, [cargarDetalle]);

  async function abrirEdicion() {
    setOpcionesCargando(true);
    try {
      const [categoriasResponse, laboratoriosResponse] =
        await cargarOpcionesMantenciones(apiFetch);
      const [categorias, laboratorios] = await Promise.all([
        categoriasResponse.ok ? categoriasResponse.json() : [],
        laboratoriosResponse.ok ? laboratoriosResponse.json() : [],
      ]);
      setOpciones({ categorias, laboratorios });
      setEditando(true);
    } catch {
      toast.error("No se pudieron cargar las opciones para editar.");
    } finally {
      setOpcionesCargando(false);
    }
  }

  async function eliminarRegistro() {
    if (!registro) return;
    setBorrando(true);
    try {
      const response = await apiFetch(`/api/mantenciones/${registro.id}`, {
        method: "DELETE",
      });
      if (!response.ok && response.status !== 204) {
        const data = await response.json().catch(() => null);
        toast.error(data?.error ?? "No se pudo eliminar el registro");
        return;
      }
      toast.success("Registro eliminado");
      router.push("/mantenciones");
    } catch {
      toast.error("Ocurrió un error al eliminar");
    } finally {
      setBorrando(false);
      setConfirmarBorrado(false);
    }
  }

  if (estadoCarga === "cargando") return <SkeletonDetalle />;
  if (estadoCarga !== "listo" || !registro) {
    const mensaje =
      estadoCarga === "sin-permiso"
        ? "No tienes permiso para ver este registro."
        : estadoCarga === "no-encontrado"
          ? "No se encontró este registro de mantención."
          : "No se pudo cargar el registro. Comprueba tu conexión e inténtalo otra vez.";
    return (
      <main className="mx-auto max-w-3xl space-y-5 p-4 sm:p-6">
        <Link
          href="/mantenciones"
          className="inline-flex items-center gap-2 text-sm text-gray-600 hover:underline dark:text-gray-300"
        >
          <ArrowLeft aria-hidden="true" className="h-4 w-4" />
          Volver a mantenciones
        </Link>
        <section role="alert" className={cardClass}>
          <h1 className="text-xl font-semibold">
            {estadoCarga === "sin-permiso"
              ? "Acceso restringido"
              : "No está disponible"}
          </h1>
          <p className="mt-2 text-sm text-gray-600 dark:text-gray-300">
            {mensaje}
          </p>
          {estadoCarga === "error" && (
            <button
              type="button"
              onClick={() => void cargarDetalle()}
              className="mt-4 rounded-lg border px-3 py-2 text-sm"
            >
              Reintentar
            </button>
          )}
        </section>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-7xl space-y-5 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          href="/mantenciones"
          className="inline-flex items-center gap-2 text-sm text-gray-600 hover:underline dark:text-gray-300"
        >
          <ArrowLeft aria-hidden="true" className="h-4 w-4" />
          Volver a mantenciones
        </Link>
        {registro.puedeEditar && (
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => void abrirEdicion()}
              disabled={opcionesCargando}
              className="inline-flex items-center gap-2 rounded-lg border border-gray-300 px-3 py-2 text-sm font-medium transition-colors hover:bg-gray-50 disabled:opacity-60 dark:border-zinc-600 dark:hover:bg-zinc-800"
            >
              <Pencil aria-hidden="true" className="h-4 w-4" />
              {opcionesCargando ? "Cargando…" : "Editar"}
            </button>
            <button
              type="button"
              onClick={() => setConfirmarBorrado(true)}
              className="inline-flex items-center gap-2 rounded-lg border border-red-200 px-3 py-2 text-sm font-medium text-red-700 transition-colors hover:bg-red-50 dark:border-red-900 dark:text-red-300 dark:hover:bg-red-950/40"
            >
              <Trash2 aria-hidden="true" className="h-4 w-4" />
              Eliminar
            </button>
          </div>
        )}
      </div>

      <header className="rounded-xl border border-gray-200 bg-white p-5 dark:border-zinc-700 dark:bg-zinc-800 sm:p-6">
        <p className="text-sm text-gray-500 dark:text-gray-400">
          Registro de mantención #{registro.id}
        </p>
        <h1 className="mt-1 text-2xl font-semibold text-gray-900 dark:text-white sm:text-3xl">
          {registro.categoria.nombre}
        </h1>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <ChipsRegistro registro={registro} />
          <p className="inline-flex items-center gap-2 text-sm text-gray-600 dark:text-gray-300">
            <UserRound aria-hidden="true" className="h-4 w-4" />
            Registrado por{" "}
            <span className="font-medium text-gray-900 dark:text-white">
              {registro.autorNombre}
            </span>
            <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs dark:bg-zinc-700">
              {nombreRol(registro.autorRol)}
            </span>
          </p>
        </div>
      </header>

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.15fr)_minmax(360px,0.85fr)]">
        <div className="space-y-5">
          <section className={cardClass} aria-labelledby="que-se-hizo-heading">
            <h2 id="que-se-hizo-heading" className="text-lg font-semibold">
              Qué se hizo
            </h2>
            <div className="mt-4 flex flex-wrap gap-2">
              <span className="rounded-full bg-[var(--brand-primary)]/10 px-3 py-1 text-sm font-medium text-[var(--brand-primary)]">
                {registro.categoria.nombre}
              </span>
              <span className="rounded-full bg-gray-100 px-3 py-1 text-sm text-gray-700 dark:bg-zinc-700 dark:text-gray-200">
                {claseLabel(registro.clase)}
              </span>
            </div>
            <p className="mt-4 whitespace-pre-wrap break-words text-sm leading-6 text-gray-800 dark:text-gray-100">
              {registro.descripcion}
            </p>
          </section>
          <OtrasMantenciones registro={registro} />
        </div>
        <div className="space-y-5">
          <UbicacionMantencion registro={registro} />
          <OrigenRegistro registro={registro} />
        </div>
      </div>

      {editando && (
        <EditarMantencionDialog
          registro={registro}
          categorias={opciones.categorias}
          laboratorios={opciones.laboratorios}
          onClose={() => setEditando(false)}
          onSaved={() => {
            setEditando(false);
            void cargarDetalle();
          }}
        />
      )}
      {confirmarBorrado && (
        <div
          className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirmar-eliminar-heading"
        >
          <div className="w-full max-w-md rounded-xl bg-white shadow-lg dark:bg-zinc-800">
            <div className="border-b border-gray-200 px-5 py-4 dark:border-zinc-700">
              <h2
                id="confirmar-eliminar-heading"
                className="text-lg font-semibold"
              >
                Eliminar mantención
              </h2>
            </div>
            <div className="px-5 py-4 text-sm text-gray-700 dark:text-gray-300">
              <p>
                ¿Seguro que quieres eliminar este registro? No se puede
                deshacer.
              </p>
              <p className="mt-2 rounded-lg bg-gray-50 p-3 text-xs dark:bg-zinc-900">
                {claseLabel(registro.clase)} · {registro.categoria.nombre} ·{" "}
                {formatFechaHora(registro.fechaRealizacion)}
                <br />
                {registro.descripcion}
              </p>
            </div>
            <div className="flex items-center justify-end gap-2 border-t border-gray-200 px-5 py-4 dark:border-zinc-700">
              <button
                type="button"
                onClick={() => setConfirmarBorrado(false)}
                disabled={borrando}
                className="btn-secondary h-9 rounded-xl px-3 text-sm"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => void eliminarRegistro()}
                disabled={borrando}
                className="h-9 rounded-xl bg-red-600 px-3 text-sm text-white transition hover:bg-red-700 disabled:opacity-60"
              >
                {borrando ? "Eliminando…" : "Sí, eliminar"}
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
