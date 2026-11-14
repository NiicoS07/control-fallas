"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useSession } from "next-auth/react";
import SwitchSegmentado from "@/components/ui/SwitchSegmentado";
import { Skeleton, SkeletonCard, SkeletonList } from "@/components/ui/Skeleton";
import { useTheme } from "@/contexts/ThemeContext";
import { apiFetch } from "@/lib/api/client";
import { newUuid } from "@/lib/uuid";
import { etiquetaRol, inicialesPerfil } from "@/lib/usuarios/perfil";
import { useEtiquetaBreadcrumb } from "@/app/components/BreadcrumbsContext";

type RolUsuario = "ADMIN" | "SOPORTE_TECNICO" | "DOCENTE" | "SUPERADMIN" | string;
type Perfil = {
  id: string;
  nombre: string;
  apellido: string | null;
  email: string;
  rut: string;
  telefono: string;
  rol: RolUsuario;
  version: number;
  tenant?: { nombre: string } | null;
};
type BorradorPerfil = { nombre: string; apellido: string; telefono: string };
type VistaInicio = "mi-dia" | "mapa" | "tickets";

const CARD = "rounded-2xl border border-slate-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900";
const INPUT = "mt-1 min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-950";


function borradorDesdePerfil(perfil: Perfil): BorradorPerfil {
  return { nombre: perfil.nombre, apellido: perfil.apellido ?? "", telefono: perfil.telefono ?? "" };
}

function esVistaInicio(valor: string | null): valor is VistaInicio {
  return valor === "mi-dia" || valor === "mapa" || valor === "tickets";
}

function usePerfil() {
  const { data: session, update } = useSession();
  const [perfil, setPerfil] = useState<Perfil | null>(null);
  const [borrador, setBorrador] = useState<BorradorPerfil>({ nombre: "", apellido: "", telefono: "" });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const dirty = useMemo(() => !!perfil && (
    borrador.nombre !== perfil.nombre || borrador.apellido !== (perfil.apellido ?? "") || borrador.telefono !== (perfil.telefono ?? "")
  ), [borrador, perfil]);

  useEffect(() => {
    let mounted = true;
    apiFetch("/api/perfil")
      .then(async (response) => {
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error?.message ?? payload.error ?? "No pudimos cargar tu perfil.");
        if (!mounted) return;
        const loaded = payload.perfil as Perfil;
        setPerfil(loaded);
        setBorrador(borradorDesdePerfil(loaded));
      })
      .catch((error: unknown) => {
        if (mounted) setMessage(error instanceof Error ? error.message : "No pudimos cargar tu perfil.");
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => { mounted = false; };
  }, []);

  const descartar = () => {
    if (perfil) setBorrador(borradorDesdePerfil(perfil));
    setMessage("");
  };

  const guardar = async () => {
    if (!perfil) return;
    if (!borrador.nombre.trim()) {
      setMessage("El nombre es obligatorio.");
      return;
    }
    if (!/^\+?[0-9\s().-]{7,24}$/.test(borrador.telefono.trim())) {
      setMessage("Ingresa un teléfono válido de Chile.");
      return;
    }
    setSaving(true);
    setMessage("");
    try {
      const response = await apiFetch("/api/perfil", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", "Idempotency-Key": newUuid() },
        body: JSON.stringify({
          nombre: borrador.nombre.trim(),
          apellido: borrador.apellido.trim(),
          telefono: borrador.telefono.trim(),
          version: perfil.version,
        }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error?.message ?? payload.error ?? "No se pudieron guardar los cambios.");
      const updated = payload.perfil as Perfil;
      setPerfil(updated);
      setBorrador(borradorDesdePerfil(updated));
      const nombreActualizado = [updated.nombre, updated.apellido].filter(Boolean).join(" ");
      await update({ name: nombreActualizado });
      window.dispatchEvent(new CustomEvent("perfil:nombre-actualizado", { detail: nombreActualizado }));
      setMessage("Cambios guardados.");
    } catch (error: unknown) {
      setMessage(error instanceof Error ? error.message : "No se pudieron guardar los cambios.");
    } finally {
      setSaving(false);
    }
  };

  return { perfil, borrador, setBorrador, loading, saving, message, dirty, descartar, guardar, session };
}

function PerfilLateral({ perfil }: { perfil: Perfil }) {
  return (
    <aside className={`${CARD} h-fit`}>
      <div className="flex items-center gap-3">
        <div className="grid h-14 w-14 shrink-0 place-items-center rounded-full bg-[var(--brand-primary)] font-semibold text-white">
          {inicialesPerfil(perfil.nombre, perfil.apellido)}
        </div>
        <div className="min-w-0">
          <p className="truncate font-semibold">{perfil.nombre} {perfil.apellido}</p>
          <p className="truncate text-sm text-slate-600 dark:text-zinc-400">{perfil.email}</p>
        </div>
      </div>
      <dl className="mt-5 space-y-3 text-sm">
        <div><dt className="text-slate-500 dark:text-zinc-400">Rol</dt><dd>{etiquetaRol(perfil.rol)}</dd></div>
        <div><dt className="text-slate-500 dark:text-zinc-400">Institución</dt><dd>{perfil.tenant?.nombre ?? "—"}</dd></div>
      </dl>
    </aside>
  );
}

function CampoSoloLectura({ etiqueta, valor }: { etiqueta: string; valor: string }) {
  return (
    <label className="text-sm">
      {etiqueta}
      <input className={`${INPUT} opacity-70`} value={valor} readOnly />
      <span className="text-xs text-slate-500">Lo cambia un administrador</span>
    </label>
  );
}

function PerfilDatosPersonales({ perfil, borrador, setBorrador, dirty, saving, message, descartar, guardar }: {
  perfil: Perfil;
  borrador: BorradorPerfil;
  setBorrador: (value: BorradorPerfil) => void;
  dirty: boolean;
  saving: boolean;
  message: string;
  descartar: () => void;
  guardar: () => void;
}) {
  return (
    <section className={CARD}>
      <h2 className="font-semibold">Datos personales</h2>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <label className="text-sm">Nombre<input className={INPUT} value={borrador.nombre} onChange={(event) => setBorrador({ ...borrador, nombre: event.target.value })} /></label>
        <label className="text-sm">Apellido<input className={INPUT} value={borrador.apellido} onChange={(event) => setBorrador({ ...borrador, apellido: event.target.value })} /></label>
        <label className="text-sm">Teléfono<input className={INPUT} value={borrador.telefono} onChange={(event) => setBorrador({ ...borrador, telefono: event.target.value })} /></label>
        <CampoSoloLectura etiqueta="RUT" valor={perfil.rut} />
        <div className="sm:col-span-2"><CampoSoloLectura etiqueta="Correo electrónico" valor={perfil.email} /></div>
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button className="rounded-xl border px-4 py-2 text-sm disabled:opacity-50" disabled={!dirty || saving} onClick={descartar}>Descartar</button>
        <button className="rounded-xl bg-[var(--brand-primary)] px-4 py-2 text-sm font-medium text-white disabled:opacity-50" disabled={!dirty || saving} onClick={guardar}>{saving ? "Guardando…" : "Guardar cambios"}</button>
        {message && <span className="text-sm" role="status">{message}</span>}
      </div>
    </section>
  );
}

function PerfilSeguridad() {
  return (
    <section className={CARD}>
      <h2 className="font-semibold">Seguridad</h2>
      <Link className="mt-3 block rounded-xl border p-4 text-sm hover:border-[var(--brand-primary)]" href="/perfil/cambiar-contrasena">
        Contraseña <span className="float-right">Cambiar →</span>
      </Link>
    </section>
  );
}

export function SesionesActivasSeccion() {
  return (
    <section className={CARD}>
      <h2 className="font-semibold">Sesiones activas</h2>
      <p className="mt-1 text-sm text-slate-600 dark:text-zinc-400">Pronto podrás revisar los dispositivos donde has iniciado sesión.</p>
    </section>
  );
}

function PerfilPreferencias({ perfil, rol, sessionId }: { perfil: Perfil; rol?: string; sessionId?: string }) {
  const { preference, setThemePreference } = useTheme();
  const [vista, setVista] = useState<VistaInicio>("mi-dia");
  useEffect(() => {
    if (!sessionId) return;
    try {
      const saved = localStorage.getItem(`inicio:vista:${sessionId}`);
      if (esVistaInicio(saved)) setVista(saved);
    } catch {}
  }, [sessionId]);
  const cambioVista = (value: VistaInicio) => {
    setVista(value);
    try { localStorage.setItem(`inicio:vista:${perfil.id}`, value); } catch {}
  };
  return (
    <section className={CARD}>
      <h2 className="font-semibold">Preferencias</h2>
      <div className="mt-4 space-y-4">
        <div>
          <p className="mb-2 text-sm font-medium">Tema</p>
          <SwitchSegmentado etiqueta="Tema" valor={preference} onChange={setThemePreference} opciones={[
            { valor: "light", etiqueta: "Claro" },
            { valor: "dark", etiqueta: "Oscuro" },
            { valor: "system", etiqueta: "Sistema" },
          ]} />
        </div>
        {rol === "SOPORTE_TECNICO" && (
          <div>
            <p className="mb-2 text-sm font-medium">Pantalla de inicio</p>
            <SwitchSegmentado etiqueta="Pantalla de inicio" valor={vista} onChange={cambioVista} opciones={[
              { valor: "mi-dia", etiqueta: "Mi día" },
              { valor: "mapa", etiqueta: "Mapa y tickets" },
            ]} />
          </div>
        )}
      </div>
    </section>
  );
}

function PerfilSkeleton() {
  return (
    <div className="grid gap-5 md:grid-cols-[16rem_1fr]" aria-busy="true" aria-label="Cargando perfil">
      <SkeletonCard className="h-64" />
      <div className="space-y-4">
        <Skeleton className="h-8 w-48" />
        <SkeletonList rows={3} />
        <SkeletonCard className="h-72" />
      </div>
    </div>
  );
}

export default function PerfilPage() {
  const state = usePerfil();
  useEtiquetaBreadcrumb("Mi perfil");
  const rol = (state.session?.user as { rol?: string } | undefined)?.rol;
  const sessionId = (state.session?.user as { id?: string } | undefined)?.id;

  if (state.loading) {
    return <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6"><PerfilSkeleton /></main>;
  }
  if (!state.perfil) {
    return <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6"><p role="alert">{state.message || "No pudimos cargar tu perfil."}</p></main>;
  }
  return (
    <main className="mx-auto max-w-5xl space-y-6 px-4 py-8 text-slate-900 dark:text-zinc-100 sm:px-6">
      <header>
        <h1 className="text-2xl font-semibold">Mi perfil</h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-zinc-400">Administra tus datos personales y preferencias.</p>
      </header>
      <div className="grid gap-6 md:grid-cols-[16rem_1fr]">
        <PerfilLateral perfil={state.perfil} />
        <div className="space-y-5">
          <PerfilDatosPersonales perfil={state.perfil} borrador={state.borrador} setBorrador={state.setBorrador} dirty={state.dirty} saving={state.saving} message={state.message} descartar={state.descartar} guardar={state.guardar} />
          <p className="rounded-xl border border-blue-200 bg-blue-50 p-4 text-sm text-blue-900 dark:border-blue-900 dark:bg-blue-950/30 dark:text-blue-100">Tus tickets y comentarios anteriores mostrarán tu nombre actual para que el historial se mantenga claro.</p>
          <PerfilSeguridad />
          <SesionesActivasSeccion />
          <PerfilPreferencias perfil={state.perfil} rol={rol} sessionId={sessionId} />
        </div>
      </div>
    </main>
  );
}
