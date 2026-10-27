"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  LOGO_PADDING_DEFAULT,
  LOGO_RADIUS_PERCENT_DEFAULT,
  LOGO_SIZE_DESKTOP_DEFAULT,
  LOGO_SIZE_WEB_DEFAULT,
} from "@control-fallas/shared";
import {
  activateInstitution,
  createInstitution,
  getInstitution,
  publishBranding,
  saveOnboarding,
  saveQuotas,
  updateIdentity,
  RestClientError,
} from "../../_lib/api";
import type { InstitutionDetail, QuotaLimits } from "../../_lib/types";

type Step = "identidad" | "branding" | "cuotas" | "admin" | "revision";
const STEPS: { key: Step; label: string }[] = [
  { key: "identidad", label: "Identidad" },
  { key: "branding", label: "Branding" },
  { key: "cuotas", label: "Cuotas" },
  { key: "admin", label: "Administrador principal" },
  { key: "revision", label: "Revisión" },
];

type Draft = {
  id: string | null;
  version: number;
  nombre: string;
  slug: string;
  primaryColor: string;
  accentColor: string;
  secondaryColor: string;
  logo: File | null;
  brandingVersion: number | null;
  quotas: QuotaLimits;
  quotaVersion: number | null;
  admin: { email: string; nombre: string; apellido: string; rut: string; telefono: string };
  onboardingVersion: number | null;
};

const EMPTY_DRAFT: Draft = {
  id: null,
  version: 1,
  nombre: "",
  slug: "",
  primaryColor: "#1D3A6B",
  accentColor: "#2F5FB8",
  secondaryColor: "#1D3A6B",
  logo: null,
  brandingVersion: null,
  quotas: { maxAdmins: 3, maxSupportUsers: 5, maxEquipment: 100, maxSpaces: 20 },
  quotaVersion: null,
  admin: { email: "", nombre: "", apellido: "", rut: "", telefono: "" },
  onboardingVersion: null,
};

function errorMessage(err: unknown): string {
  if (err instanceof RestClientError) {
    if (err.code === "GLOBAL_IDENTITY_CONFLICT") return "Ese valor ya está en uso en la plataforma";
    return err.message;
  }
  return "Ocurrió un error inesperado";
}

export default function NewInstitutionWizardPage() {
  const router = useRouter();
  const [step, setStep] = useState<Step>("identidad");
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activating, setActivating] = useState(false);
  const [activationResult, setActivationResult] = useState<{ id: string } | null>(null);

  function goto(next: Step) {
    setError(null);
    setStep(next);
  }

  async function handleIdentitySubmit() {
    setError(null);
    if (!draft.nombre.trim() || !draft.slug.trim()) {
      setError("Nombre y slug son requeridos");
      return;
    }
    setSaving(true);
    try {
      if (!draft.id) {
        const created = await createInstitution({ nombre: draft.nombre.trim(), slug: draft.slug.trim() });
        setDraft((d) => ({ ...d, id: created.id, version: created.version, nombre: created.nombre, slug: created.slug }));
      } else {
        const updated = await updateIdentity(draft.id, {
          expectedTenantVersion: draft.version,
          nombre: draft.nombre.trim(),
          slug: draft.slug.trim(),
        });
        setDraft((d) => ({ ...d, version: updated.version, nombre: updated.nombre, slug: updated.slug }));
      }
      goto("branding");
    } catch (err) {
      if (err instanceof RestClientError && err.code === "TENANT_VERSION_CONFLICT" && draft.id) {
        const fresh = await getInstitution(draft.id);
        applyDetail(fresh);
      }
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  function applyDetail(detail: InstitutionDetail) {
    setDraft((d) => ({
      ...d,
      id: detail.id,
      version: detail.version,
      nombre: detail.nombre,
      slug: detail.slug,
      primaryColor: detail.branding?.primaryColor ?? d.primaryColor,
      accentColor: detail.branding?.accentColor ?? d.accentColor,
      secondaryColor: detail.branding?.secondaryColor ?? d.secondaryColor,
      brandingVersion: detail.branding?.version ?? null,
      quotas: detail.quotas
        ? { maxAdmins: detail.quotas.maxAdmins, maxSupportUsers: detail.quotas.maxSupportUsers, maxEquipment: detail.quotas.maxEquipment, maxSpaces: detail.quotas.maxSpaces }
        : d.quotas,
      quotaVersion: detail.quotas?.version ?? null,
      admin: detail.onboarding
        ? { email: detail.onboarding.email, nombre: detail.onboarding.nombre, apellido: detail.onboarding.apellido, rut: detail.onboarding.rut, telefono: detail.onboarding.telefono }
        : d.admin,
      onboardingVersion: detail.onboarding?.version ?? null,
    }));
  }

  async function handleBrandingSubmit() {
    if (!draft.id) return;
    setError(null);
    setSaving(true);
    try {
      const saved = await publishBranding(draft.id, {
        expectedBrandingVersion: draft.brandingVersion,
        primaryColor: draft.primaryColor,
        accentColor: draft.accentColor,
        secondaryColor: draft.secondaryColor,
        logoFondoActivo: false,
        logoFondoColor: "#FFFFFF",
        // El wizard de alta no ofrece estos controles todavía (igual que ya
        // decidió el ticket fondo-logo-branding con el interruptor del
        // fondo): quedan en sus defaults, editables después desde el editor.
        logoPadding: LOGO_PADDING_DEFAULT,
        logoRadiusPercent: LOGO_RADIUS_PERCENT_DEFAULT,
        logoSizeWeb: LOGO_SIZE_WEB_DEFAULT,
        logoSizeDesktop: LOGO_SIZE_DESKTOP_DEFAULT,
        logo: draft.logo,
      });
      setDraft((d) => ({ ...d, brandingVersion: saved.version, logo: null }));
      goto("cuotas");
    } catch (err) {
      if (err instanceof RestClientError && err.code === "BRANDING_VERSION_CONFLICT") {
        const fresh = await getInstitution(draft.id);
        applyDetail(fresh);
      }
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  async function handleQuotasSubmit() {
    if (!draft.id) return;
    setError(null);
    const { maxAdmins, maxSupportUsers, maxEquipment, maxSpaces } = draft.quotas;
    if (![maxAdmins, maxSupportUsers, maxEquipment, maxSpaces].every((v) => Number.isInteger(v) && v >= 1)) {
      setError("Todos los límites deben ser enteros positivos");
      return;
    }
    setSaving(true);
    try {
      const saved = await saveQuotas(draft.id, {
        expectedQuotaVersion: draft.quotaVersion,
        limits: draft.quotas,
        reason: "Definición de cuotas durante alta de institución",
      });
      setDraft((d) => ({ ...d, quotaVersion: saved.version, quotas: saved.limits }));
      goto("admin");
    } catch (err) {
      if (err instanceof RestClientError && err.code === "QUOTA_VERSION_CONFLICT") {
        const fresh = await getInstitution(draft.id);
        applyDetail(fresh);
      }
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  async function handleAdminSubmit() {
    if (!draft.id) return;
    setError(null);
    const { email, nombre, apellido, rut, telefono } = draft.admin;
    if (!email.trim() || !nombre.trim() || !apellido.trim() || !rut.trim() || !telefono.trim()) {
      setError("Todos los datos del administrador principal son requeridos");
      return;
    }
    setSaving(true);
    try {
      const saved = await saveOnboarding(draft.id, {
        expectedOnboardingVersion: draft.onboardingVersion,
        admin: draft.admin,
      });
      setDraft((d) => ({ ...d, onboardingVersion: saved.version }));
      goto("revision");
    } catch (err) {
      if (err instanceof RestClientError && err.code === "ONBOARDING_VERSION_CONFLICT" && draft.id) {
        const fresh = await getInstitution(draft.id);
        applyDetail(fresh);
      }
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  async function handleActivate() {
    if (!draft.id) return;
    setError(null);
    setActivating(true);
    try {
      await activateInstitution(draft.id, draft.version);
      setActivationResult({ id: draft.id });
    } catch (err) {
      if (err instanceof RestClientError && (err.code === "TENANT_VERSION_CONFLICT" || err.code === "TENANT_NOT_READY") && draft.id) {
        const fresh = await getInstitution(draft.id);
        applyDetail(fresh);
      }
      setError(errorMessage(err));
    } finally {
      setActivating(false);
    }
  }

  if (activationResult) {
    return (
      <div className="mx-auto max-w-lg rounded-lg border border-emerald-200 bg-emerald-50 p-8 text-center">
        <h1 className="text-xl font-semibold text-emerald-900">Institución activada</h1>
        <p className="mt-2 text-sm text-emerald-800">
          El administrador principal aparece como invitación pendiente hasta que complete su cuenta.
        </p>
        <div className="mt-6 flex justify-center gap-3">
          <button
            type="button"
            onClick={() => router.push(`/platform/instituciones/${activationResult.id}`)}
            className="rounded-md bg-[var(--cf-boton)] px-4 py-2 text-sm font-medium text-white hover:brightness-110"
          >
            Ir a la ficha
          </button>
          <button
            type="button"
            onClick={() => router.push("/platform")}
            className="rounded-md border border-[var(--cf-borde)] px-4 py-2 text-sm hover:bg-[var(--cf-fondo)]"
          >
            Volver al dashboard
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <h1 className="text-2xl font-semibold">Crear institución</h1>

      <ol className="flex flex-wrap gap-2 text-sm">
        {STEPS.map((s, i) => (
          <li
            key={s.key}
            className={`rounded-full px-3 py-1 ${s.key === step ? "bg-[var(--cf-boton)] text-white" : "bg-[var(--cf-fondo)] text-[var(--cf-gris-texto)]"}`}
          >
            {i + 1}. {s.label}
          </li>
        ))}
      </ol>

      {error && <p className="rounded-md bg-red-50 p-3 text-sm text-red-700">{error}</p>}

      {step === "identidad" && (
        <div className="space-y-4 rounded-lg border border-[var(--cf-borde)] bg-[var(--cf-superficie)] p-6">
          <div>
            <label className="block text-sm font-medium">Nombre visible</label>
            <input
              type="text"
              value={draft.nombre}
              onChange={(e) => setDraft((d) => ({ ...d, nombre: e.target.value }))}
              className="mt-1 w-full rounded-md border border-[var(--cf-borde)] px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-sm font-medium">Slug</label>
            <input
              type="text"
              value={draft.slug}
              onChange={(e) => setDraft((d) => ({ ...d, slug: e.target.value.toLowerCase() }))}
              className="mt-1 w-full rounded-md border border-[var(--cf-borde)] px-3 py-2 text-sm"
            />
            <p className="mt-1 text-xs text-[var(--cf-gris-texto)]">
              Ruta pública: <code>/{draft.slug || "..."}</code>. Cambiar el slug después de activar modificará la dirección
              usada por los usuarios de la institución.
            </p>
          </div>
          <div className="flex justify-end">
            <button
              type="button"
              disabled={saving}
              onClick={handleIdentitySubmit}
              className="rounded-md bg-[var(--cf-boton)] px-4 py-2 text-sm font-medium text-white hover:brightness-110 disabled:opacity-50"
            >
              {saving ? "Guardando…" : "Continuar"}
            </button>
          </div>
        </div>
      )}

      {step === "branding" && (
        <div className="space-y-4 rounded-lg border border-[var(--cf-borde)] bg-[var(--cf-superficie)] p-6">
          <div className="grid grid-cols-3 gap-4">
            <div>
              <label className="block text-sm font-medium">Color principal</label>
              <input
                type="color"
                value={draft.primaryColor}
                onChange={(e) => setDraft((d) => ({ ...d, primaryColor: e.target.value }))}
                className="mt-1 h-10 w-full rounded-md border border-[var(--cf-borde)]"
              />
            </div>
            <div>
              <label className="block text-sm font-medium">Color de acento</label>
              <input
                type="color"
                value={draft.accentColor}
                onChange={(e) => setDraft((d) => ({ ...d, accentColor: e.target.value }))}
                className="mt-1 h-10 w-full rounded-md border border-[var(--cf-borde)]"
              />
            </div>
            <div>
              <label className="block text-sm font-medium">Botones secundarios</label>
              <input
                type="color"
                value={draft.secondaryColor}
                onChange={(e) => setDraft((d) => ({ ...d, secondaryColor: e.target.value }))}
                className="mt-1 h-10 w-full rounded-md border border-[var(--cf-borde)]"
              />
            </div>
          </div>
          <div>
            <label className="block text-sm font-medium">Logo (PNG, WebP o SVG, opcional)</label>
            <input
              type="file"
              accept="image/png,image/webp,image/svg+xml,.svg"
              onChange={(e) => setDraft((d) => ({ ...d, logo: e.target.files?.[0] ?? null }))}
              className="mt-1 w-full text-sm"
            />
          </div>
          <div className="rounded-md border border-dashed border-[var(--cf-borde)] p-4">
            <p className="mb-2 text-xs uppercase text-[var(--cf-gris-texto)]">Vista previa</p>
            <div
              className="flex h-16 items-center gap-3 rounded-md px-4 text-white"
              style={{ backgroundColor: draft.primaryColor }}
            >
              <span className="rounded px-2 py-1 text-xs" style={{ backgroundColor: draft.accentColor }}>
                {draft.nombre || "Nombre de la institución"}
              </span>
            </div>
            <div className="mt-3 flex gap-2">
              <span className="rounded-md px-3 py-1.5 text-xs font-medium text-white" style={{ backgroundColor: draft.primaryColor }}>Botón principal</span>
              <span className="rounded-md border px-3 py-1.5 text-xs font-medium" style={{ borderColor: draft.secondaryColor, color: draft.secondaryColor }}>Botón secundario</span>
            </div>
          </div>
          <div className="flex justify-between">
            <button type="button" onClick={() => goto("identidad")} className="text-sm text-[var(--cf-gris-texto)] hover:underline">
              Atrás
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={handleBrandingSubmit}
              className="rounded-md bg-[var(--cf-boton)] px-4 py-2 text-sm font-medium text-white hover:brightness-110 disabled:opacity-50"
            >
              {saving ? "Guardando…" : "Continuar"}
            </button>
          </div>
        </div>
      )}

      {step === "cuotas" && (
        <div className="space-y-4 rounded-lg border border-[var(--cf-borde)] bg-[var(--cf-superficie)] p-6">
          {([
            ["maxAdmins", "Administradores"],
            ["maxSupportUsers", "Soportes"],
            ["maxEquipment", "Equipos"],
            ["maxSpaces", "Espacios"],
          ] as const).map(([key, label]) => (
            <div key={key}>
              <label className="block text-sm font-medium">{label}</label>
              <input
                type="number"
                min={1}
                value={draft.quotas[key]}
                onChange={(e) => setDraft((d) => ({ ...d, quotas: { ...d.quotas, [key]: Number(e.target.value) } }))}
                className="mt-1 w-full rounded-md border border-[var(--cf-borde)] px-3 py-2 text-sm"
              />
            </div>
          ))}
          <div className="flex justify-between">
            <button type="button" onClick={() => goto("branding")} className="text-sm text-[var(--cf-gris-texto)] hover:underline">
              Atrás
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={handleQuotasSubmit}
              className="rounded-md bg-[var(--cf-boton)] px-4 py-2 text-sm font-medium text-white hover:brightness-110 disabled:opacity-50"
            >
              {saving ? "Guardando…" : "Continuar"}
            </button>
          </div>
        </div>
      )}

      {step === "admin" && (
        <div className="space-y-4 rounded-lg border border-[var(--cf-borde)] bg-[var(--cf-superficie)] p-6">
          {([
            ["email", "Correo"],
            ["nombre", "Nombre"],
            ["apellido", "Apellido"],
            ["rut", "RUT"],
            ["telefono", "Teléfono"],
          ] as const).map(([key, label]) => (
            <div key={key}>
              <label className="block text-sm font-medium">{label}</label>
              <input
                type="text"
                value={draft.admin[key]}
                onChange={(e) => setDraft((d) => ({ ...d, admin: { ...d.admin, [key]: e.target.value } }))}
                className="mt-1 w-full rounded-md border border-[var(--cf-borde)] px-3 py-2 text-sm"
              />
            </div>
          ))}
          <div className="flex justify-between">
            <button type="button" onClick={() => goto("cuotas")} className="text-sm text-[var(--cf-gris-texto)] hover:underline">
              Atrás
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={handleAdminSubmit}
              className="rounded-md bg-[var(--cf-boton)] px-4 py-2 text-sm font-medium text-white hover:brightness-110 disabled:opacity-50"
            >
              {saving ? "Guardando…" : "Continuar"}
            </button>
          </div>
        </div>
      )}

      {step === "revision" && (
        <div className="space-y-4 rounded-lg border border-[var(--cf-borde)] bg-[var(--cf-superficie)] p-6">
          <dl className="grid grid-cols-2 gap-3 text-sm">
            <dt className="text-[var(--cf-gris-texto)]">Nombre</dt>
            <dd>{draft.nombre}</dd>
            <dt className="text-[var(--cf-gris-texto)]">Slug</dt>
            <dd>/{draft.slug}</dd>
            <dt className="text-[var(--cf-gris-texto)]">Colores</dt>
            <dd className="flex gap-2">
              <span className="h-4 w-4 rounded" style={{ backgroundColor: draft.primaryColor }} />
              <span className="h-4 w-4 rounded" style={{ backgroundColor: draft.accentColor }} />
              <span className="h-4 w-4 rounded" style={{ backgroundColor: draft.secondaryColor }} />
            </dd>
            <dt className="text-[var(--cf-gris-texto)]">Cuotas</dt>
            <dd>
              {draft.quotas.maxAdmins} admins · {draft.quotas.maxSupportUsers} soportes · {draft.quotas.maxEquipment} equipos · {draft.quotas.maxSpaces} espacios
            </dd>
            <dt className="text-[var(--cf-gris-texto)]">Administrador principal</dt>
            <dd>{draft.admin.nombre} {draft.admin.apellido} ({draft.admin.email})</dd>
          </dl>
          <div className="flex justify-between">
            <button type="button" onClick={() => goto("admin")} className="text-sm text-[var(--cf-gris-texto)] hover:underline">
              Atrás
            </button>
            <button
              type="button"
              disabled={activating}
              onClick={handleActivate}
              className="rounded-md bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-50"
            >
              {activating ? "Activando…" : "Activar institución"}
            </button>
          </div>
        </div>
      )}

      <p className="text-xs text-[var(--cf-gris-texto)]">
        El progreso se guarda automáticamente en cada paso. Puedes salir y retomar la institución en preparación desde el dashboard.
      </p>
    </div>
  );
}
