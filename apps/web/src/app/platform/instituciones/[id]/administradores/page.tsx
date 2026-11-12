'use client';

import { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  getInstitution, listAdmins, inviteAdmin, resendAdminInvite, setAdminState, setPrimaryAdmin, RestClientError,
} from '../../../_lib/api';
import type { AdminListItem, AdminsResponse, InstitutionDetail } from '../../../_lib/types';
import { adminVisibleState, ADMIN_VISIBLE_STATE_LABELS } from '../../../_lib/types';
import { SkeletonTable } from '@/components/ui/Skeleton';

type Banner = { tone: 'error' | 'success' | 'info'; text: string } | null;

const EMPTY_INVITE = { email: '', nombre: '', apellido: '', rut: '', telefono: '' };

export default function AdministradoresPage() {
  const params = useParams<{ id: string }>();
  const tenantId = params.id;

  const [tenant, setTenant] = useState<InstitutionDetail | null>(null);
  const [data, setData] = useState<AdminsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState<Banner>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [showInvite, setShowInvite] = useState(false);
  const [inviteForm, setInviteForm] = useState(EMPTY_INVITE);
  const [inviting, setInviting] = useState(false);

  const [disableTarget, setDisableTarget] = useState<AdminListItem | null>(null);
  const [disableReason, setDisableReason] = useState('');

  const [primaryTarget, setPrimaryTarget] = useState<AdminListItem | null>(null);
  const [primaryReason, setPrimaryReason] = useState('');

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const [tenantDetail, admins] = await Promise.all([getInstitution(tenantId), listAdmins(tenantId)]);
      setTenant(tenantDetail);
      setData(admins);
    } catch (error) {
      setBanner({ tone: 'error', text: error instanceof RestClientError ? error.message : 'No se pudo cargar administradores' });
    } finally {
      setLoading(false);
    }
  }, [tenantId]);

  useEffect(() => { reload(); }, [reload]);

  async function handleInvite(e: React.FormEvent) {
    e.preventDefault();
    if (!tenant) return;
    setInviting(true);
    setBanner(null);
    try {
      await inviteAdmin(tenantId, {
        expectedTenantVersion: tenant.version,
        email: inviteForm.email.trim(),
        nombre: inviteForm.nombre.trim(),
        apellido: inviteForm.apellido.trim() || undefined,
        rut: inviteForm.rut.trim(),
        telefono: inviteForm.telefono.trim(),
      });
      setShowInvite(false);
      setInviteForm(EMPTY_INVITE);
      setBanner({ tone: 'success', text: 'Invitación enviada' });
      await reload();
    } catch (error) {
      if (error instanceof RestClientError && error.code === 'GLOBAL_IDENTITY_CONFLICT') {
        setBanner({ tone: 'error', text: 'Ese correo ya está en uso en la plataforma. No es posible invitarlo aquí.' });
      } else if (error instanceof RestClientError && error.code === 'TENANT_QUOTA_EXCEEDED') {
        setBanner({ tone: 'error', text: 'No hay cupo de administradores disponible. Ajusta el límite en la pestaña Cuotas.' });
      } else {
        setBanner({ tone: 'error', text: error instanceof RestClientError ? error.message : 'No se pudo invitar al administrador' });
      }
    } finally {
      setInviting(false);
    }
  }

  async function handleResend(admin: AdminListItem) {
    setBusyId(admin.id);
    setBanner(null);
    try {
      const res = await resendAdminInvite(tenantId, admin.id);
      if (!res.ok) {
        const payload = await res.json().catch(() => null);
        throw new RestClientError(payload?.error?.message ?? 'No se pudo reenviar', res.status, payload?.error?.code);
      }
      setBanner({ tone: 'success', text: `Invitación reenviada a ${admin.email}` });
      await reload();
    } catch (error) {
      setBanner({ tone: 'error', text: error instanceof RestClientError ? error.message : 'No se pudo reenviar la invitación' });
    } finally {
      setBusyId(null);
    }
  }

  async function handleReactivate(admin: AdminListItem) {
    setBusyId(admin.id);
    setBanner(null);
    try {
      await setAdminState(tenantId, admin.id, { expectedUserVersion: admin.version, state: 'ACTIVE' });
      setBanner({ tone: 'success', text: `${admin.email} reactivado` });
      await reload();
    } catch (error) {
      if (error instanceof RestClientError && error.code === 'TENANT_QUOTA_EXCEEDED') {
        setBanner({ tone: 'error', text: 'La cuota de administradores está completa. Ajusta el límite en la pestaña Cuotas antes de reactivar.' });
      } else {
        setBanner({ tone: 'error', text: error instanceof RestClientError ? error.message : 'No se pudo reactivar' });
      }
    } finally {
      setBusyId(null);
    }
  }

  async function confirmDisable() {
    if (!disableTarget) return;
    setBusyId(disableTarget.id);
    setBanner(null);
    try {
      await setAdminState(tenantId, disableTarget.id, {
        expectedUserVersion: disableTarget.version,
        state: 'DISABLED',
        reason: disableReason.trim(),
      });
      setBanner({ tone: 'success', text: `${disableTarget.email} desactivado` });
      setDisableTarget(null);
      setDisableReason('');
      await reload();
    } catch (error) {
      setBanner({ tone: 'error', text: error instanceof RestClientError ? error.message : 'No se pudo desactivar' });
    } finally {
      setBusyId(null);
    }
  }

  async function confirmPrimary() {
    if (!primaryTarget || !tenant) return;
    setBusyId(primaryTarget.id);
    setBanner(null);
    try {
      await setPrimaryAdmin(tenantId, {
        expectedTenantVersion: tenant.version,
        userId: primaryTarget.id,
        reason: primaryReason.trim(),
      });
      setBanner({ tone: 'success', text: `${primaryTarget.email} es ahora el administrador principal` });
      setPrimaryTarget(null);
      setPrimaryReason('');
      await reload();
    } catch (error) {
      setBanner({ tone: 'error', text: error instanceof RestClientError ? error.message : 'No se pudo cambiar el principal' });
    } finally {
      setBusyId(null);
    }
  }

  if (loading && !data) return <SkeletonTable rows={6} columns={4} />;
  if (!data) return null;

  const quotaFull = data.quota.limit !== null && data.quota.usage >= data.quota.limit;
  const previousPrimary = data.admins.find((a) => a.id === data.primaryAdminId) ?? null;
  const eligibleForPrimary = data.admins.filter(
    (a) => a.id !== data.primaryAdminId && (a.accountState === 'ACTIVE' || a.accountState === 'INVITED'),
  );

  return (
    <div className="space-y-4">
      {banner && (
        <div className={`rounded-md px-4 py-2 text-sm ${
          banner.tone === 'error' ? 'bg-red-50 text-red-700' : banner.tone === 'success' ? 'bg-green-50 text-green-700' : 'bg-[var(--cf-fondo)] text-[var(--cf-tinta)]'
        }`}
        >
          {banner.text}
        </div>
      )}

      <div className="flex items-center justify-between rounded-lg border border-[var(--cf-borde)] bg-[var(--cf-superficie)] p-4">
        <div className="text-sm text-[var(--cf-gris-texto)]">
          Consumo de administradores: <span className="font-semibold text-[var(--cf-tinta)]">{data.quota.usage}</span>
          {' / '}
          <span className="font-semibold text-[var(--cf-tinta)]">{data.quota.limit ?? 'sin límite'}</span>
          {quotaFull && <span className="ml-2 text-red-600 font-medium">Cuota completa</span>}
        </div>
        <div className="flex items-center gap-3">
          <Link href={`/platform/instituciones/${tenantId}/cuotas`} className="text-sm text-[var(--cf-gris-texto)] underline">
            Ver cuotas
          </Link>
          <button
            type="button"
            onClick={() => setShowInvite(true)}
            className="rounded-md bg-[var(--cf-boton)] px-3 py-1.5 text-sm font-medium text-white hover:brightness-110"
          >
            Invitar administrador
          </button>
        </div>
      </div>

      <div className="overflow-x-auto rounded-lg border border-[var(--cf-borde)] bg-[var(--cf-superficie)]">
        <table className="w-full text-sm">
          <thead className="bg-[var(--cf-fondo)] text-left text-[var(--cf-gris-texto)]">
            <tr>
              <th className="px-4 py-2">Nombre</th>
              <th className="px-4 py-2">Email</th>
              <th className="px-4 py-2">Estado</th>
              <th className="px-4 py-2">Principal</th>
              <th className="px-4 py-2 text-right">Acciones</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--cf-borde)]">
            {data.admins.map((admin) => {
              const visible = adminVisibleState(admin);
              const isBusy = busyId === admin.id;
              return (
                <tr key={admin.id}>
                  <td className="px-4 py-2">{admin.nombre} {admin.apellido ?? ''}</td>
                  <td className="px-4 py-2 text-[var(--cf-gris-texto)]">{admin.email}</td>
                  <td className="px-4 py-2">
                    <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                      visible === 'ACTIVE' ? 'bg-green-100 text-green-700'
                        : visible === 'DISABLED' ? 'bg-[var(--cf-fondo)] text-[var(--cf-gris-texto)]'
                        : visible === 'EXPIRED' ? 'bg-amber-100 text-amber-700'
                        : 'bg-blue-100 text-blue-700'
                    }`}
                    >
                      {ADMIN_VISIBLE_STATE_LABELS[visible]}
                    </span>
                  </td>
                  <td className="px-4 py-2">{admin.isPrimary ? 'Sí' : ''}</td>
                  <td className="px-4 py-2">
                    <div className="flex justify-end gap-2">
                      {(visible === 'PENDING' || visible === 'EXPIRED') && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleResend(admin)}
                          className="text-blue-600 hover:underline disabled:opacity-50"
                        >
                          Reenviar
                        </button>
                      )}
                      {visible === 'DISABLED' && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleReactivate(admin)}
                          className="text-green-600 hover:underline disabled:opacity-50"
                        >
                          Reactivar
                        </button>
                      )}
                      {visible !== 'DISABLED' && !admin.isPrimary && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => setDisableTarget(admin)}
                          className="text-red-600 hover:underline disabled:opacity-50"
                        >
                          Desactivar
                        </button>
                      )}
                      {visible !== 'DISABLED' && admin.isPrimary && (
                        <span className="text-xs text-[var(--cf-gris-texto)]" title="Elige otro principal antes de desactivar esta cuenta">
                          Desactivar (elige otro principal primero)
                        </span>
                      )}
                      {!admin.isPrimary && (visible === 'ACTIVE' || visible === 'PENDING') && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => setPrimaryTarget(admin)}
                          className="text-[var(--cf-gris-texto)] hover:underline disabled:opacity-50"
                        >
                          Hacer principal
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
            {data.admins.length === 0 && (
              <tr><td colSpan={5} className="px-4 py-6 text-center text-[var(--cf-gris-texto)]">Sin administradores todavía</td></tr>
            )}
          </tbody>
        </table>
      </div>

      {showInvite && (
        <Modal onClose={() => setShowInvite(false)} title="Invitar administrador">
          <form onSubmit={handleInvite} className="space-y-3">
            <Field label="Email" value={inviteForm.email} onChange={(v) => setInviteForm({ ...inviteForm, email: v })} type="email" required />
            <Field label="Nombre" value={inviteForm.nombre} onChange={(v) => setInviteForm({ ...inviteForm, nombre: v })} required />
            <Field label="Apellido" value={inviteForm.apellido} onChange={(v) => setInviteForm({ ...inviteForm, apellido: v })} />
            <Field label="RUT" value={inviteForm.rut} onChange={(v) => setInviteForm({ ...inviteForm, rut: v })} required />
            <Field label="Teléfono" value={inviteForm.telefono} onChange={(v) => setInviteForm({ ...inviteForm, telefono: v })} required />
            {quotaFull && (
              <p className="text-sm text-amber-700">
                La cuota de administradores está completa; la invitación será rechazada. <Link className="underline" href={`/platform/instituciones/${tenantId}/cuotas`}>Ir a Cuotas</Link>
              </p>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowInvite(false)} className="rounded-md border border-[var(--cf-borde)] px-3 py-1.5 text-sm">Cancelar</button>
              <button type="submit" disabled={inviting} className="rounded-md bg-[var(--cf-boton)] px-3 py-1.5 text-sm text-white disabled:opacity-50">
                {inviting ? 'Enviando…' : 'Invitar'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {disableTarget && (
        <Modal onClose={() => setDisableTarget(null)} title={`Desactivar a ${disableTarget.email}`}>
          <div className="space-y-3">
            <p className="text-sm text-[var(--cf-gris-texto)]">Esto corta sus accesos y libera su cupo de administrador. Requiere un motivo.</p>
            <textarea
              value={disableReason}
              onChange={(e) => setDisableReason(e.target.value)}
              rows={3}
              className="w-full rounded-md border border-[var(--cf-borde)] px-3 py-2 text-sm"
              placeholder="Motivo de la desactivación"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setDisableTarget(null)} className="rounded-md border border-[var(--cf-borde)] px-3 py-1.5 text-sm">Cancelar</button>
              <button
                type="button"
                onClick={confirmDisable}
                disabled={!disableReason.trim() || busyId === disableTarget.id}
                className="rounded-md bg-red-600 px-3 py-1.5 text-sm text-white disabled:opacity-50"
              >
                Desactivar
              </button>
            </div>
          </div>
        </Modal>
      )}

      {primaryTarget && (
        <Modal onClose={() => setPrimaryTarget(null)} title="Cambiar administrador principal">
          <div className="space-y-3 text-sm">
            <p>Responsable actual: <span className="font-medium">{previousPrimary?.email ?? 'ninguno'}</span></p>
            <p>Nuevo responsable: <span className="font-medium">{primaryTarget.email}</span></p>
            <textarea
              value={primaryReason}
              onChange={(e) => setPrimaryReason(e.target.value)}
              rows={3}
              className="w-full rounded-md border border-[var(--cf-borde)] px-3 py-2 text-sm"
              placeholder="Motivo del cambio"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setPrimaryTarget(null)} className="rounded-md border border-[var(--cf-borde)] px-3 py-1.5 text-sm">Cancelar</button>
              <button
                type="button"
                onClick={confirmPrimary}
                disabled={!primaryReason.trim() || busyId === primaryTarget.id}
                className="rounded-md bg-[var(--cf-boton)] px-3 py-1.5 text-sm text-white disabled:opacity-50"
              >
                Confirmar
              </button>
            </div>
          </div>
        </Modal>
      )}

      {eligibleForPrimary.length === 0 && data.admins.length > 0 && (
        <p className="text-xs text-[var(--cf-gris-texto)]">No hay otra cuenta pendiente/activa disponible para designarla principal.</p>
      )}
    </div>
  );
}

function Field({ label, value, onChange, type = 'text', required = false }: {
  label: string; value: string; onChange: (v: string) => void; type?: string; required?: boolean;
}) {
  return (
    <label className="block text-sm">
      <span className="mb-1 block text-[var(--cf-gris-texto)]">{label}{required && ' *'}</span>
      <input
        type={type}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        required={required}
        className="w-full rounded-md border border-[var(--cf-borde)] px-3 py-1.5"
      />
    </label>
  );
}

function Modal({ title, children, onClose }: { title: string; children: React.ReactNode; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
      <div className="w-full max-w-md rounded-lg bg-[var(--cf-superficie)] p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <h3 className="mb-3 text-lg font-semibold text-[var(--cf-tinta)]">{title}</h3>
        {children}
      </div>
    </div>
  );
}
