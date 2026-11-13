"use client";

import { useEtiquetaBreadcrumb } from "@/app/components/BreadcrumbsContext";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { getInstitution, listActivity, updateIdentity, RestClientError } from "../../_lib/api";
import {
  PRIMARY_ADMIN_STATE_LABELS,
  READINESS_LABELS,
  STATUS_LABELS,
  type ActivityRow,
  type InstitutionDetail,
} from "../../_lib/types";
import { formatearFechaHoraOGuion } from "@/lib/fechas";
import { SkeletonCard, SkeletonTable } from "@/components/ui/Skeleton";

export default function InstitucionResumenPage() {
  const { id } = useParams<{ id: string }>();
  const [detail, setDetail] = useState<InstitutionDetail | null>(null);
  useEtiquetaBreadcrumb(detail ? detail.nombre : null);
  const [activity, setActivity] = useState<ActivityRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({ nombre: "", slug: "" });
  const [saving, setSaving] = useState(false);

  function load() {
    setError(null);
    getInstitution(id)
      .then((d) => {
        setDetail(d);
        setForm({ nombre: d.nombre, slug: d.slug });
      })
      .catch((err) => setError(err instanceof RestClientError ? err.message : "No se pudo cargar la institución"));
    listActivity({ tenantId: id, cursor: undefined })
      .then((res) => setActivity(res.items.slice(0, 5)))
      .catch(() => undefined);
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  async function handleSaveIdentity() {
    if (!detail) return;
    setSaving(true);
    setError(null);
    try {
      const slugChanged = form.slug.trim() !== detail.slug;
      if (slugChanged) {
        const confirmed = window.confirm(
          "Cambiar el slug modificará la dirección pública usada por los usuarios de esta institución. ¿Continuar?",
        );
        if (!confirmed) {
          setSaving(false);
          return;
        }
      }
      await updateIdentity(id, {
        expectedTenantVersion: detail.version,
        nombre: form.nombre.trim(),
        slug: form.slug.trim(),
      });
      setEditing(false);
      load();
    } catch (err) {
      if (err instanceof RestClientError && err.code === "TENANT_VERSION_CONFLICT") load();
      setError(err instanceof RestClientError ? err.message : "No se pudo guardar la identidad");
    } finally {
      setSaving(false);
    }
  }

  if (error && !detail) return <p className="rounded-md bg-red-50 p-4 text-sm text-red-700">{error}</p>;
  if (!detail) return <div className="space-y-5" aria-busy="true"><SkeletonCard className="h-48" /><SkeletonTable rows={5} columns={3} /></div>;

  return (
    <div className="space-y-6">
      {error && <p className="rounded-md bg-red-50 p-3 text-sm text-red-700">{error}</p>}

      <div className="rounded-lg border border-[var(--cf-borde)] bg-[var(--cf-superficie)] p-6">
        <div className="flex items-start justify-between">
          <div>
            <p className="text-xs uppercase text-[var(--cf-gris-texto)]">{STATUS_LABELS[detail.status]}</p>
            {!editing ? (
              <>
                <h1 className="text-xl font-semibold">{detail.nombre}</h1>
                <p className="text-sm text-[var(--cf-gris-texto)]">/{detail.slug}</p>
              </>
            ) : (
              <div className="mt-2 space-y-2">
                <input
                  value={form.nombre}
                  onChange={(e) => setForm((f) => ({ ...f, nombre: e.target.value }))}
                  className="w-full rounded-md border border-[var(--cf-borde)] px-3 py-2 text-sm"
                  placeholder="Nombre"
                />
                <input
                  value={form.slug}
                  onChange={(e) => setForm((f) => ({ ...f, slug: e.target.value.toLowerCase() }))}
                  className="w-full rounded-md border border-[var(--cf-borde)] px-3 py-2 text-sm"
                  placeholder="slug"
                />
                <p className="text-xs text-amber-700">Cambiar el slug modifica la dirección pública de la institución.</p>
              </div>
            )}
          </div>
          {!editing ? (
            <button
              type="button"
              onClick={() => setEditing(true)}
              className="rounded-md border border-[var(--cf-borde)] px-3 py-1.5 text-sm hover:bg-[var(--cf-fondo)]"
            >
              Editar
            </button>
          ) : (
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  setEditing(false);
                  setForm({ nombre: detail.nombre, slug: detail.slug });
                }}
                className="rounded-md border border-[var(--cf-borde)] px-3 py-1.5 text-sm hover:bg-[var(--cf-fondo)]"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={handleSaveIdentity}
                className="rounded-md bg-[var(--cf-boton)] px-3 py-1.5 text-sm text-white hover:brightness-110 disabled:opacity-50"
              >
                {saving ? "Guardando…" : "Guardar"}
              </button>
            </div>
          )}
        </div>

        {detail.status === "PREPARATION" && (
          <div className="mt-4 rounded-md bg-amber-50 p-3 text-sm text-amber-800">
            Institución en preparación.
            {detail.readiness.missing.length > 0 ? (
              <> Faltan: {detail.readiness.missing.map((f) => READINESS_LABELS[f]).join(", ")}.</>
            ) : (
              " Lista para activar."
            )}{" "}
            <Link href={`/platform/instituciones/${id}/transiciones`} className="underline">
              Retomar alta
            </Link>
          </div>
        )}
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="rounded-lg border border-[var(--cf-borde)] bg-[var(--cf-superficie)] p-4">
          <p className="text-xs uppercase text-[var(--cf-gris-texto)]">Administrador principal</p>
          {detail.primaryAdmin ? (
            <>
              <p className="mt-1 font-medium">{detail.primaryAdmin.nombre} {detail.primaryAdmin.apellido}</p>
              <p className="text-sm text-[var(--cf-gris-texto)]">{detail.primaryAdmin.email}</p>
              <p className="text-sm text-[var(--cf-gris-texto)]">
                {PRIMARY_ADMIN_STATE_LABELS[detail.primaryAdmin.accountState as keyof typeof PRIMARY_ADMIN_STATE_LABELS] ?? detail.primaryAdmin.accountState}
              </p>
            </>
          ) : (
            <p className="mt-1 text-sm text-[var(--cf-gris-texto)]">Sin administrador designado</p>
          )}
        </div>

        <div className="rounded-lg border border-[var(--cf-borde)] bg-[var(--cf-superficie)] p-4">
          <p className="text-xs uppercase text-[var(--cf-gris-texto)]">Consumo de cuotas</p>
          {detail.quotas ? (
            <ul className="mt-1 space-y-1 text-sm">
              <li>Administradores: {detail.quotas.usage.admins}/{detail.quotas.maxAdmins} ({detail.quotas.alerts.admins})</li>
              <li>Soportes: {detail.quotas.usage.supportUsers}/{detail.quotas.maxSupportUsers} ({detail.quotas.alerts.supportUsers})</li>
              <li>Equipos: {detail.quotas.usage.equipment}/{detail.quotas.maxEquipment} ({detail.quotas.alerts.equipment})</li>
              <li>Espacios: {detail.quotas.usage.spaces}/{detail.quotas.maxSpaces} ({detail.quotas.alerts.spaces})</li>
            </ul>
          ) : (
            <p className="mt-1 text-sm text-[var(--cf-gris-texto)]">Sin cuotas configuradas</p>
          )}
        </div>
      </div>

      <div className="rounded-lg border border-[var(--cf-borde)] bg-[var(--cf-superficie)] p-4">
        <p className="mb-2 text-xs uppercase text-[var(--cf-gris-texto)]">Cambios recientes</p>
        {activity.length === 0 ? (
          <p className="text-sm text-[var(--cf-gris-texto)]">Sin actividad registrada.</p>
        ) : (
          <ul className="space-y-2 text-sm">
            {activity.map((row) => (
              <li key={row.id} className="flex justify-between border-b border-[var(--cf-borde)] pb-2 last:border-0">
                <span>{row.action}</span>
                <span className="text-[var(--cf-gris-texto)]">{formatearFechaHoraOGuion(row.createdAt)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="flex justify-end">
        <Link href="/platform" className="text-sm text-[var(--cf-gris-texto)] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-primary)]">
          Volver al dashboard
        </Link>
      </div>
    </div>
  );
}
