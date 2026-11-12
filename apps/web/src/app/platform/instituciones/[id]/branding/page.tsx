"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import {
  LOGO_PADDING_MAX,
  LOGO_PADDING_MIN,
  LOGO_RADIUS_PERCENT_MAX,
  LOGO_RADIUS_PERCENT_MIN,
  LOGO_SIZE_DESKTOP_MAX,
  LOGO_SIZE_MIN,
  LOGO_SIZE_WEB_MAX,
  type TenantTheme,
} from "@control-fallas/shared";
import { BrandedLogo } from "@/components/branding/BrandedLogo";
import { getInstitution, publishBranding, RestClientError } from "../../../_lib/api";
import { hasLowContrast, sampleLogoLowContrastRatio } from "../../../_lib/logo-contrast";
import { fetchPublishedLogoAsFile, LogoRasterizeError, rasterizeLogoToPng } from "../../../_lib/rasterize-logo";
import { normalizeThemeForPublish } from "../../../_lib/theme-editor";
import type { InstitutionDetail } from "../../../_lib/types";
import { AparienciaAvanzada } from "./AparienciaAvanzada";
import { SkeletonForm } from "@/components/ui/Skeleton";

type PreviewSurface = "web" | "escritorio" | "movil";

type LocalDraft = {
  nombre: string;
  primaryColor: string;
  accentColor: string;
  secondaryColor: string;
  logoFondoActivo: boolean;
  logoFondoColor: string;
  logoPadding: number;
  logoRadiusPercent: number;
  logoSizeWeb: number;
  logoSizeDesktop: number;
  logo: File | null;
  logoPreviewUrl: string | null;
  /** Variante PNG rasterizada en el navegador para el `logo` de arriba; null si no hace falta (ya es PNG). */
  logoPng: File | null;
  logoPngPreviewUrl: string | null;
  /** Apariencia avanzada (navbar/footer/botones). `null`: nada personalizado, todo se deriva. */
  theme: TenantTheme | null;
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
  const [rasterizing, setRasterizing] = useState(false);
  const [generatingVariant, setGeneratingVariant] = useState(false);
  const [contrastWarning, setContrastWarning] = useState(false);

  function load() {
    setError(null);
    getInstitution(id).then((d) => {
      setDetail(d);
      setDraft({
        nombre: d.nombre,
        primaryColor: d.branding?.primaryColor ?? "#0f172a",
        accentColor: d.branding?.accentColor ?? "#2563eb",
        secondaryColor: d.branding?.secondaryColor ?? d.branding?.primaryColor ?? "#0f172a",
        logoFondoActivo: d.branding?.logoFondoActivo ?? false,
        logoFondoColor: d.branding?.logoFondoColor ?? "#FFFFFF",
        logoPadding: d.branding?.logoPadding ?? 6,
        logoRadiusPercent: d.branding?.logoRadiusPercent ?? 30,
        logoSizeWeb: d.branding?.logoSizeWeb ?? 32,
        logoSizeDesktop: d.branding?.logoSizeDesktop ?? 48,
        logo: null,
        logoPreviewUrl: null,
        logoPng: null,
        logoPngPreviewUrl: null,
        theme: d.branding?.theme ?? null,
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
      logoFondoActivo: detail.branding?.logoFondoActivo ?? false,
      logoFondoColor: detail.branding?.logoFondoColor ?? "#FFFFFF",
      logoPadding: detail.branding?.logoPadding ?? 6,
      logoRadiusPercent: detail.branding?.logoRadiusPercent ?? 30,
      logoSizeWeb: detail.branding?.logoSizeWeb ?? 32,
      logoSizeDesktop: detail.branding?.logoSizeDesktop ?? 48,
      logo: null,
      logoPreviewUrl: null,
      logoPng: null,
      logoPngPreviewUrl: null,
      theme: detail.branding?.theme ?? null,
    });
    setConfirming(false);
    setSuccess(false);
  }

  async function handleLogoChange(file: File | null) {
    setError(null);
    if (!file) {
      setDraft((d) => (d ? { ...d, logo: null, logoPreviewUrl: null, logoPng: null, logoPngPreviewUrl: null } : d));
      return;
    }
    const logoPreviewUrl = URL.createObjectURL(file);
    if (file.type === "image/png") {
      // Ya es PNG: es su propia variante, el servidor la deduplica. No hace falta rasterizar.
      setDraft((d) => (d ? { ...d, logo: file, logoPreviewUrl, logoPng: null, logoPngPreviewUrl: null } : d));
      return;
    }
    setRasterizing(true);
    try {
      const logoPng = await rasterizeLogoToPng(file);
      setDraft((d) => (d ? { ...d, logo: file, logoPreviewUrl, logoPng, logoPngPreviewUrl: URL.createObjectURL(logoPng) } : d));
    } catch (err) {
      setError(err instanceof LogoRasterizeError ? err.message : "No se pudo generar la variante PNG del logo en el navegador");
      setDraft((d) => (d ? { ...d, logo: null, logoPreviewUrl: null, logoPng: null, logoPngPreviewUrl: null } : d));
    } finally {
      setRasterizing(false);
    }
  }

  async function handleGenerateVariant() {
    if (!detail?.branding?.logoAssetId || !detail.branding.logoMimeType) return;
    setError(null);
    setGeneratingVariant(true);
    try {
      const originalFile = await fetchPublishedLogoAsFile(detail.branding.logoAssetId, detail.branding.logoMimeType);
      const logoPng = await rasterizeLogoToPng(originalFile);
      await publishBranding(id, {
        expectedBrandingVersion: detail.branding.version,
        primaryColor: detail.branding.primaryColor,
        accentColor: detail.branding.accentColor,
        secondaryColor: detail.branding.secondaryColor,
        logoFondoActivo: detail.branding.logoFondoActivo,
        logoFondoColor: detail.branding.logoFondoColor,
        logoPadding: detail.branding.logoPadding,
        logoRadiusPercent: detail.branding.logoRadiusPercent,
        logoSizeWeb: detail.branding.logoSizeWeb,
        logoSizeDesktop: detail.branding.logoSizeDesktop,
        logo: null,
        logoPng,
      });
      setSuccess(true);
      load();
    } catch (err) {
      if (err instanceof RestClientError && err.code === "BRANDING_VERSION_CONFLICT") {
        setError("El branding publicado cambió desde que abriste esta pantalla. Vuelve a cargar antes de generar la variante.");
      } else {
        setError(err instanceof RestClientError || err instanceof LogoRasterizeError ? err.message : "No se pudo generar la variante PNG");
      }
    } finally {
      setGeneratingVariant(false);
    }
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
        logoFondoActivo: draft.logoFondoActivo,
        logoFondoColor: draft.logoFondoColor,
        logoPadding: draft.logoPadding,
        logoRadiusPercent: draft.logoRadiusPercent,
        logoSizeWeb: draft.logoSizeWeb,
        logoSizeDesktop: draft.logoSizeDesktop,
        logo: draft.logo,
        logoPng: draft.logoPng,
        theme: normalizeThemeForPublish(draft.theme),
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

  const logoUrlForContrast = draft?.logoPreviewUrl
    ?? (detail?.branding?.logoAssetId ? `/api/public/branding-assets/${detail.branding.logoAssetId}` : null);

  useEffect(() => {
    if (!draft || draft.logoFondoActivo || !logoUrlForContrast) {
      setContrastWarning(false);
      return;
    }
    let cancelled = false;
    sampleLogoLowContrastRatio(logoUrlForContrast, draft.primaryColor).then((ratio) => {
      if (cancelled) return;
      setContrastWarning(ratio !== null && hasLowContrast(ratio));
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft?.logoFondoActivo, draft?.primaryColor, logoUrlForContrast]);

  if (!detail || !draft) return <SkeletonForm fields={5} />;

  const hasChanges = detail.branding
    ? draft.primaryColor !== detail.branding.primaryColor
      || draft.accentColor !== detail.branding.accentColor
      || draft.secondaryColor !== detail.branding.secondaryColor
      || draft.logoFondoActivo !== detail.branding.logoFondoActivo
      || draft.logoFondoColor !== detail.branding.logoFondoColor
      || draft.logoPadding !== detail.branding.logoPadding
      || draft.logoRadiusPercent !== detail.branding.logoRadiusPercent
      || draft.logoSizeWeb !== detail.branding.logoSizeWeb
      || draft.logoSizeDesktop !== detail.branding.logoSizeDesktop
      || draft.logo !== null
      || JSON.stringify(draft.theme) !== JSON.stringify(detail.branding.theme ?? null)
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
              onChange={(e) => handleLogoChange(e.target.files?.[0] ?? null)}
              className="mt-1 w-full text-sm"
            />
            {rasterizing && <p className="mt-1 text-xs text-[var(--cf-gris-texto)]">Generando la variante PNG en el navegador…</p>}
            {draft.logoPng && (
              <p className="mt-1 flex items-center gap-2 text-xs text-[var(--cf-gris-texto)]">
                Variante PNG lista para publicar:
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={draft.logoPngPreviewUrl ?? undefined} alt="Variante PNG del logo" className="h-6 w-6 rounded border border-[var(--cf-borde)] bg-white object-contain" />
              </p>
            )}
            {!draft.logo && detail.branding?.logoAssetId && detail.branding.logoMimeType !== "image/png" && !detail.branding.logoPngAssetId && (
              <button
                type="button"
                onClick={handleGenerateVariant}
                disabled={generatingVariant}
                className="mt-2 rounded-md border border-[var(--cf-borde)] px-3 py-1.5 text-xs font-medium hover:bg-[var(--cf-fondo)] disabled:opacity-50"
              >
                {generatingVariant ? "Generando versión PNG…" : "Generar versión PNG"}
              </button>
            )}
          </div>
          <div>
            <label className="flex items-center gap-2 text-sm font-medium">
              <input
                type="checkbox"
                checked={draft.logoFondoActivo}
                onChange={(e) => setDraft((d) => (d ? { ...d, logoFondoActivo: e.target.checked } : d))}
                className="h-4 w-4 rounded border-[var(--cf-borde)]"
              />
              Fondo detrás del logo
            </label>
            <input
              type="color"
              value={draft.logoFondoColor}
              onChange={(e) => setDraft((d) => (d ? { ...d, logoFondoColor: e.target.value } : d))}
              disabled={!draft.logoFondoActivo}
              className="mt-1 h-10 w-full rounded-md border border-[var(--cf-borde)] disabled:opacity-50"
            />
            {contrastWarning && (
              <p className="mt-2 rounded-md bg-amber-50 p-2 text-xs text-amber-800">
                El logo tiene poco contraste con el color principal. Considera activar el fondo detrás del logo.
              </p>
            )}
            <div className="mt-3 grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[var(--cf-gris-texto)]">
                  Padding del fondo ({draft.logoPadding}px)
                </label>
                <input
                  type="range"
                  min={LOGO_PADDING_MIN}
                  max={LOGO_PADDING_MAX}
                  value={draft.logoPadding}
                  disabled={!draft.logoFondoActivo}
                  onChange={(e) => setDraft((d) => (d ? { ...d, logoPadding: Number(e.target.value) } : d))}
                  className="mt-1 w-full disabled:opacity-50"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--cf-gris-texto)]">
                  Redondeo ({draft.logoRadiusPercent}%)
                </label>
                <input
                  type="range"
                  min={LOGO_RADIUS_PERCENT_MIN}
                  max={LOGO_RADIUS_PERCENT_MAX}
                  value={draft.logoRadiusPercent}
                  disabled={!draft.logoFondoActivo}
                  onChange={(e) => setDraft((d) => (d ? { ...d, logoRadiusPercent: Number(e.target.value) } : d))}
                  className="mt-1 w-full disabled:opacity-50"
                />
              </div>
            </div>
          </div>
          <div>
            <label className="block text-sm font-medium">Tamaño del logo</label>
            <div className="mt-1 grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[var(--cf-gris-texto)]">
                  Web ({draft.logoSizeWeb}px)
                </label>
                <input
                  type="range"
                  min={LOGO_SIZE_MIN}
                  max={LOGO_SIZE_WEB_MAX}
                  value={draft.logoSizeWeb}
                  onChange={(e) => setDraft((d) => (d ? { ...d, logoSizeWeb: Number(e.target.value) } : d))}
                  className="w-full"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--cf-gris-texto)]">
                  Escritorio ({draft.logoSizeDesktop}px)
                </label>
                <input
                  type="range"
                  min={LOGO_SIZE_MIN}
                  max={LOGO_SIZE_DESKTOP_MAX}
                  value={draft.logoSizeDesktop}
                  onChange={(e) => setDraft((d) => (d ? { ...d, logoSizeDesktop: Number(e.target.value) } : d))}
                  className="w-full"
                />
              </div>
            </div>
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
              disabled={!hasChanges || publishing || rasterizing}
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
            {/* Mismo componente que el navbar real (BrandedLogo): sin el recuadro
                blanco fijo que tenía antes esta vista previa, para que no pueda
                divergir de lo que ven los usuarios reales. */}
            <BrandedLogo
              logoUrl={logoUrlForContrast}
              displayName={draft.nombre}
              fondoActivo={draft.logoFondoActivo}
              fondoColor={draft.logoFondoColor}
              fondoPadding={draft.logoPadding}
              fondoRadiusPercent={draft.logoRadiusPercent}
              sizePx={surface === "escritorio" ? draft.logoSizeDesktop : draft.logoSizeWeb}
              imageClassName="w-auto"
              fallbackClassName="flex items-center justify-center rounded-full bg-white text-sm font-bold text-[var(--brand-primary)]"
              plain
            />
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

      <AparienciaAvanzada
        brand={{ primaryColor: draft.primaryColor, accentColor: draft.accentColor, secondaryColor: draft.secondaryColor }}
        theme={draft.theme}
        onThemeChange={(theme) => setDraft((d) => (d ? { ...d, theme } : d))}
        displayName={draft.nombre}
        logoUrl={logoUrlForContrast}
        logoFondoActivo={draft.logoFondoActivo}
        logoFondoColor={draft.logoFondoColor}
        logoPadding={draft.logoPadding}
        logoRadiusPercent={draft.logoRadiusPercent}
        logoSizeWeb={draft.logoSizeWeb}
        logoSizeDesktop={draft.logoSizeDesktop}
      />

      <div className="rounded-lg border border-[var(--cf-borde)] bg-[var(--cf-superficie)] p-4">
        <p className="text-xs uppercase text-[var(--cf-gris-texto)]">Publicado actualmente</p>
        {detail.branding ? (
          <div className="mt-2 flex items-center gap-3 text-sm">
            <span className="h-4 w-4 rounded" style={{ backgroundColor: detail.branding.primaryColor }} />
            <span className="h-4 w-4 rounded" style={{ backgroundColor: detail.branding.accentColor }} />
            <span className="h-4 w-4 rounded" style={{ backgroundColor: detail.branding.secondaryColor }} />
            <span className="text-[var(--cf-gris-texto)]">versión {detail.branding.version}</span>
            {detail.branding.logoAssetId && (
              <span className="text-xs text-[var(--cf-gris-texto)]">
                {detail.branding.logoPngAssetId
                  ? "logo con variante PNG (se muestra en PDF y correos)"
                  : "logo sin variante PNG: no aparecerá en PDF ni correos"}
              </span>
            )}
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
