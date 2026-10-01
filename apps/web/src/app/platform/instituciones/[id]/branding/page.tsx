"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { getInstitution, publishBranding, RestClientError } from "../../../_lib/api";
import type { InstitutionDetail } from "../../../_lib/types";

type PreviewSurface = "web" | "escritorio" | "movil";

type LocalDraft = {
  nombre: string;
  primaryColor: string;
  accentColor: string;
  secondaryColor: string;
  logo: File | null;
  logoPreviewUrl: string | null;
};

export default function InstitucionBrandingPage() {
  const { id } = useParams<{ id: string }>();
  const [detail, setDetail] = useState<InstitutionDetail | null>(null);
  const [draft, setDraft] = useState<LocalDraft | null>(null);
  const [surface, setSurface] = useState<PreviewSurface>("web");
  const [error, setError] = useState<string | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [success, setSuccess] = useState(false);

  function load() {
    setError(null);
    getInstitution(id).then((d) => {
      setDetail(d);
      setDraft({
        nombre: d.nombre,
        primaryColor: d.branding?.primaryColor ?? "#0f172a",
        accentColor: d.branding?.accentColor ?? "#2563eb",
        secondaryColor: d.branding?.secondaryColor ?? d.branding?.primaryColor ?? "#0f172a",
        logo: null,
        logoPreviewUrl: null,
      });
    }).catch((err) => setError(err instanceof RestClientError ? err.message : "No se pudo cargar el branding"));
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  function discard() {
    if (!detail) return;
    setDraft({
      nombre: detail.nombre,
      primaryColor: detail.branding?.primaryColor ?? "#0f172a",
      accentColor: detail.branding?.accentColor ?? "#2563eb",
      secondaryColor: detail.branding?.secondaryColor ?? detail.branding?.primaryColor ?? "#0f172a",
      logo: null,
      logoPreviewUrl: null,
    });
    setConfirming(false);
    setSuccess(false);
  }

  async function handlePublish() {
    if (!detail || !draft) return;
    setPublishing(true);
    setError(null);
    try {
      await publishBranding(id, {
        expectedBrandingVersion: detail.branding?.version ?? null,
        primaryColor: draft.primaryColor,
        accentColor: draft.accentColor,
        secondaryColor: draft.secondaryColor,
        logo: draft.logo,
      });
      setSuccess(true);
      setConfirming(false);
      load();
    } catch (err) {
      if (err instanceof RestClientError && err.code === "BRANDING_VERSION_CONFLICT") {
        setError("El branding publicado cambió desde que abriste esta pantalla. Tu edición local se conserva; revisa antes de reintentar.");
      } else {
        setError(err instanceof RestClientError ? err.message : "No se pudo publicar el branding");
      }
    } finally {
      setPublishing(false);
    }
  }

  if (!detail || !draft) return <p className="text-sm text-[var(--cf-gris-texto)]">Cargando…</p>;

  const hasChanges = detail.branding
    ? draft.primaryColor !== detail.branding.primaryColor || draft.accentColor !== detail.branding.accentColor || draft.secondaryColor !== detail.branding.secondaryColor || draft.logo !== null
    : true;

  return (
    <div className="space-y-6">
      {error && <p className="rounded-md bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {success && <p className="rounded-md bg-emerald-50 p-3 text-sm text-emerald-800">Branding publicado correctamente.</p>}

      <div className="grid gap-6 sm:grid-cols-2">
        <div className="space-y-4 rounded-lg border border-[var(--cf-borde)] bg-[var(--cf-superficie)] p-6">
          <h2 className="text-sm font-semibold">Edición local</h2>
          <div>
            <label className="block text-sm font-medium">Color principal</label>
            <input
              type="color"
              value={draft.primaryColor}
              onChange={(e) => setDraft((d) => (d ? { ...d, primaryColor: e.target.value } : d))}
              className="mt-1 h-10 w-full rounded-md border border-[var(--cf-borde)]"
            />
          </div>
          <div>
            <label className="block text-sm font-medium">Color de acento</label>
            <input
              type="color"
              value={draft.accentColor}
              onChange={(e) => setDraft((d) => (d ? { ...d, accentColor: e.target.value } : d))}
              className="mt-1 h-10 w-full rounded-md border border-[var(--cf-borde)]"
            />
          </div>
          <div>
            <label className="block text-sm font-medium">Color de botones secundarios</label>
            <input
              type="color"
              value={draft.secondaryColor}
              onChange={(e) => setDraft((d) => (d ? { ...d, secondaryColor: e.target.value } : d))}
              className="mt-1 h-10 w-full rounded-md border border-[var(--cf-borde)]"
            />
          </div>
          <div>
            <label className="block text-sm font-medium">Logo (PNG, WebP o SVG)</label>
            <input
              type="file"
              accept="image/png,image/webp,image/svg+xml,.svg"
              onChange={(e) => {
                const file = e.target.files?.[0] ?? null;
                setDraft((d) => (d ? { ...d, logo: file, logoPreviewUrl: file ? URL.createObjectURL(file) : null } : d));
              }}
              className="mt-1 w-full text-sm"
            />
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={discard}
              disabled={!hasChanges}
              className="rounded-md border border-[var(--cf-borde)] px-4 py-2 text-sm hover:bg-[var(--cf-fondo)] disabled:opacity-50"
            >
              Descartar
            </button>
            <button
              type="button"
              onClick={() => setConfirming(true)}
              disabled={!hasChanges || publishing}
              className="rounded-md bg-[var(--cf-boton)] px-4 py-2 text-sm font-medium text-white hover:brightness-110 disabled:opacity-50"
            >
              Publicar
            </button>
          </div>
        </div>

        <div className="space-y-4 rounded-lg border border-[var(--cf-borde)] bg-[var(--cf-superficie)] p-6">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">Vista previa (no afecta usuarios reales)</h2>
            <select
              value={surface}
              onChange={(e) => setSurface(e.target.value as PreviewSurface)}
              className="rounded-md border border-[var(--cf-borde)] px-2 py-1 text-xs"
            >
              <option value="web">Web</option>
              <option value="escritorio">Escritorio</option>
              <option value="movil">Móvil</option>
            </select>
          </div>
          <div
            className={`flex items-center gap-3 rounded-md p-4 text-white ${surface === "movil" ? "h-40 w-40 flex-col justify-center rounded-3xl mx-auto" : "h-20"}`}
            style={{ backgroundColor: draft.primaryColor }}
          >
            {draft.logoPreviewUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={draft.logoPreviewUrl} alt="Logo" className="h-8 w-8 rounded object-contain bg-[var(--cf-superficie)] p-1" />
            )}
            <span className="rounded px-2 py-1 text-xs font-medium" style={{ backgroundColor: draft.accentColor }}>
              {draft.nombre}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-md px-3 py-1.5 text-xs font-medium text-white" style={{ backgroundColor: draft.primaryColor }}>
              Botón principal
            </span>
            <span
              className="rounded-md border px-3 py-1.5 text-xs font-medium"
              style={{ borderColor: draft.secondaryColor, color: draft.secondaryColor }}
            >
              Botón secundario
            </span>
          </div>
          <p className="text-xs text-[var(--cf-gris-texto)]">Los SVG se sanean al publicar: se eliminan scripts, eventos y referencias externas.</p>
        </div>
      </div>

      <div className="rounded-lg border border-[var(--cf-borde)] bg-[var(--cf-superficie)] p-4">
        <p className="text-xs uppercase text-[var(--cf-gris-texto)]">Publicado actualmente</p>
        {detail.branding ? (
          <div className="mt-2 flex items-center gap-3 text-sm">
            <span className="h-4 w-4 rounded" style={{ backgroundColor: detail.branding.primaryColor }} />
            <span className="h-4 w-4 rounded" style={{ backgroundColor: detail.branding.accentColor }} />
            <span className="h-4 w-4 rounded" style={{ backgroundColor: detail.branding.secondaryColor }} />
            <span className="text-[var(--cf-gris-texto)]">versión {detail.branding.version}</span>
          </div>
        ) : (
          <p className="mt-1 text-sm text-[var(--cf-gris-texto)]">Sin branding publicado todavía.</p>
        )}
      </div>

      {confirming && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-lg bg-[var(--cf-superficie)] p-6">
            <h3 className="text-lg font-semibold">Confirmar publicación</h3>
            <p className="mt-2 text-sm text-[var(--cf-gris-texto)]">Se reemplazará la identidad visible por los clientes web, escritorio y móvil.</p>
            <div className="mt-4 grid grid-cols-2 gap-4 text-sm">
              <div>
                <p className="text-xs uppercase text-[var(--cf-gris-texto)]">Antes</p>
                <div className="mt-1 flex gap-2">
                  <span className="h-6 w-6 rounded" style={{ backgroundColor: detail.branding?.primaryColor ?? "#e2e8f0" }} />
                  <span className="h-6 w-6 rounded" style={{ backgroundColor: detail.branding?.accentColor ?? "#e2e8f0" }} />
                  <span className="h-6 w-6 rounded" style={{ backgroundColor: detail.branding?.secondaryColor ?? "#e2e8f0" }} />
                </div>
              </div>
              <div>
                <p className="text-xs uppercase text-[var(--cf-gris-texto)]">Después</p>
                <div className="mt-1 flex gap-2">
                  <span className="h-6 w-6 rounded" style={{ backgroundColor: draft.primaryColor }} />
                  <span className="h-6 w-6 rounded" style={{ backgroundColor: draft.accentColor }} />
                  <span className="h-6 w-6 rounded" style={{ backgroundColor: draft.secondaryColor }} />
                </div>
              </div>
            </div>
            <div className="mt-6 flex justify-end gap-2">
              <button type="button" onClick={() => setConfirming(false)} className="rounded-md border border-[var(--cf-borde)] px-4 py-2 text-sm hover:bg-[var(--cf-fondo)]">
                Cancelar
              </button>
              <button
                type="button"
                disabled={publishing}
                onClick={handlePublish}
                className="rounded-md bg-[var(--cf-boton)] px-4 py-2 text-sm font-medium text-white hover:brightness-110 disabled:opacity-50"
              >
                {publishing ? "Publicando…" : "Confirmar publicación"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
