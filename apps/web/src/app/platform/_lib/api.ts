import { apiFetch, apiJson, RestClientError } from '@/lib/api/client';
import type { TenantTheme } from '@control-fallas/shared';
import type {
  InstitutionDetail, InstitutionListResponse, MailTemplateFields, MailTemplateRow, MailTemplateType,
  MailTemplatesResponse, QuotaLimits, TenantStatus,
} from './types';

export { RestClientError };

export type ListFilters = {
  q?: string;
  status?: TenantStatus;
  page?: number;
  pageSize?: number;
};

export function listInstitutions(filters: ListFilters): Promise<InstitutionListResponse> {
  const params = new URLSearchParams();
  if (filters.q) params.set('q', filters.q);
  if (filters.status) params.set('status', filters.status);
  if (filters.page) params.set('page', String(filters.page));
  if (filters.pageSize) params.set('pageSize', String(filters.pageSize));
  const qs = params.toString();
  return apiJson<InstitutionListResponse>(`/api/platform/institutions${qs ? `?${qs}` : ''}`);
}

export function getInstitution(id: string): Promise<InstitutionDetail> {
  return apiJson<InstitutionDetail>(`/api/platform/institutions/${id}`);
}

export function createInstitution(input: { nombre: string; slug: string }) {
  return apiJson<{ id: string; slug: string; nombre: string; status: TenantStatus; version: number }>(
    '/api/platform/institutions',
    { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input) },
  );
}

export function updateIdentity(id: string, input: { expectedTenantVersion: number; nombre?: string; slug?: string }) {
  return apiJson<{ id: string; slug: string; nombre: string; version: number }>(
    `/api/platform/institutions/${id}`,
    { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input) },
  );
}

export function saveOnboarding(id: string, input: {
  expectedOnboardingVersion: number | null;
  admin: { email: string; nombre: string; apellido: string; rut: string; telefono: string };
}) {
  return apiJson<{ tenantId: string; version: number }>(
    `/api/platform/institutions/${id}/onboarding`,
    { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input) },
  );
}

export function saveQuotas(id: string, input: { expectedQuotaVersion: number | null; limits: QuotaLimits; reason: string }) {
  return apiJson<{ tenantId: string; version: number; limits: QuotaLimits }>(
    `/api/platform/institutions/${id}/quotas`,
    { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input) },
  );
}

export async function publishBranding(id: string, input: {
  expectedBrandingVersion: number | null;
  primaryColor: string;
  accentColor: string;
  secondaryColor: string;
  logoFondoActivo: boolean;
  logoFondoColor: string;
  // Padding/redondeo/tamaño por superficie del logo (ticket
  // branding-logo-botones): el editor siempre los manda (mismo patrón que
  // logoFondoActivo/logoFondoColor arriba, no el "ausente conserva" de theme).
  logoPadding: number;
  logoRadiusPercent: number;
  logoSizeWeb: number;
  logoSizeDesktop: number;
  logo: File | null;
  logoPng?: File | null;
  /// Ausente: conserva el tema ya publicado. `null`: lo limpia (todo vuelve a
  /// derivarse). Un objeto: lo reemplaza. Mismo patrón que logoFondoActivo.
  theme?: TenantTheme | null;
}) {
  const form = new FormData();
  form.set('expectedBrandingVersion', input.expectedBrandingVersion === null ? 'null' : String(input.expectedBrandingVersion));
  form.set('primaryColor', input.primaryColor);
  form.set('accentColor', input.accentColor);
  form.set('secondaryColor', input.secondaryColor);
  form.set('logoFondoActivo', String(input.logoFondoActivo));
  form.set('logoFondoColor', input.logoFondoColor);
  form.set('logoPadding', String(input.logoPadding));
  form.set('logoRadiusPercent', String(input.logoRadiusPercent));
  form.set('logoSizeWeb', String(input.logoSizeWeb));
  form.set('logoSizeDesktop', String(input.logoSizeDesktop));
  if (input.logo) form.set('logo', input.logo);
  if (input.logoPng) form.set('logoPng', input.logoPng);
  if (input.theme !== undefined) form.set('theme', input.theme === null ? 'null' : JSON.stringify(input.theme));
  return apiJson<{
    tenantId: string; version: number; primaryColor: string; accentColor: string; secondaryColor: string;
    logoFondoActivo: boolean; logoFondoColor: string;
    logoPadding: number; logoRadiusPercent: number; logoSizeWeb: number; logoSizeDesktop: number;
    logoAssetId: string | null; logoPngAssetId: string | null; theme: TenantTheme | null;
  }>(
    `/api/platform/institutions/${id}/branding`,
    { method: 'PUT', body: form },
  );
}

export function activateInstitution(id: string, expectedTenantVersion: number) {
  return apiJson<{ id: string; status: TenantStatus; version: number; primaryAdminId: string; primaryAdminState: string }>(
    `/api/platform/institutions/${id}/activate`,
    { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ expectedTenantVersion }) },
  );
}

export function suspendInstitution(id: string, expectedTenantVersion: number, reason: string) {
  return apiJson<{ id: string; status: TenantStatus; version: number; accessEpoch: number }>(
    `/api/platform/institutions/${id}/suspend`,
    { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ expectedTenantVersion, reason }) },
  );
}

export function reactivateInstitution(id: string, expectedTenantVersion: number, reason: string) {
  return apiJson<{ id: string; status: TenantStatus; version: number }>(
    `/api/platform/institutions/${id}/reactivate`,
    { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ expectedTenantVersion, reason }) },
  );
}

export function archiveInstitution(id: string, expectedTenantVersion: number, reason: string) {
  return apiJson<{ id: string; status: TenantStatus; version: number }>(
    `/api/platform/institutions/${id}/archive`,
    { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ expectedTenantVersion, reason }) },
  );
}

export function restoreInstitution(id: string, expectedTenantVersion: number, reason: string) {
  return apiJson<{ id: string; status: TenantStatus; version: number }>(
    `/api/platform/institutions/${id}/restore`,
    { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ expectedTenantVersion, reason }) },
  );
}

export function resendAdminInvite(tenantId: string, userId: string) {
  return apiFetch(`/api/platform/institutions/${tenantId}/admins/${userId}/resend`, { method: 'POST' });
}

export function listAdmins(tenantId: string) {
  return apiJson<import('./types').AdminsResponse>(`/api/platform/institutions/${tenantId}/admins`);
}

export function inviteAdmin(tenantId: string, input: {
  expectedTenantVersion: number;
  email: string;
  nombre: string;
  apellido?: string;
  rut: string;
  telefono: string;
}) {
  return apiJson<{ id: string; email: string; nombre: string; accountState: string; version: number }>(
    `/api/platform/institutions/${tenantId}/admins`,
    { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input) },
  );
}

export function setAdminState(tenantId: string, userId: string, input: {
  expectedUserVersion: number;
  state: 'ACTIVE' | 'DISABLED';
  reason?: string;
}) {
  return apiJson<{ id: string; accountState: string; version: number; authEpoch: number }>(
    `/api/platform/institutions/${tenantId}/admins/${userId}/state`,
    { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input) },
  );
}

export function setPrimaryAdmin(tenantId: string, input: {
  expectedTenantVersion: number;
  userId: string;
  reason: string;
}) {
  return apiJson<{ id: string; primaryAdminId: string; version: number }>(
    `/api/platform/institutions/${tenantId}/primary-admin`,
    { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input) },
  );
}

export function getQuotas(tenantId: string) {
  return apiJson<import('./types').QuotasResponse>(`/api/platform/institutions/${tenantId}/quotas`);
}

export type ActivityFilters = {
  tenantId?: string;
  actorUserId?: string;
  action?: string;
  dateFrom?: string;
  dateTo?: string;
  cursor?: string;
};

function activitySearchParams(filters: ActivityFilters): URLSearchParams {
  const params = new URLSearchParams();
  if (filters.tenantId) params.set('tenantId', filters.tenantId);
  if (filters.actorUserId) params.set('actorUserId', filters.actorUserId);
  if (filters.action) params.set('action', filters.action);
  if (filters.dateFrom) params.set('dateFrom', filters.dateFrom);
  if (filters.dateTo) params.set('dateTo', filters.dateTo);
  if (filters.cursor) params.set('cursor', filters.cursor);
  return params;
}

export function listActivity(filters: ActivityFilters) {
  const qs = activitySearchParams(filters).toString();
  return apiJson<import('./types').ActivityListResponse>(`/api/platform/activity${qs ? `?${qs}` : ''}`);
}

/** Used as the href for the "Exportar" button/anchor — a plain browser navigation triggers the file download. */
export function activityExportUrl(filters: ActivityFilters): string {
  const qs = activitySearchParams(filters).toString();
  return `/api/platform/activity/export.csv${qs ? `?${qs}` : ''}`;
}

export function getMailTemplates(tenantId: string) {
  return apiJson<MailTemplatesResponse>(`/api/platform/institutions/${tenantId}/mail-templates`);
}

export function saveMailTemplate(tenantId: string, input: {
  template: MailTemplateType;
  expectedTemplateVersion: number | null;
  fields: MailTemplateFields;
}) {
  return apiJson<MailTemplateRow & { tenantId: string; template: MailTemplateType }>(
    `/api/platform/institutions/${tenantId}/mail-templates`,
    {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        template: input.template,
        expectedTemplateVersion: input.expectedTemplateVersion,
        ...input.fields,
      }),
    },
  );
}

export function previewMailTemplate(tenantId: string, input: { template: MailTemplateType } & MailTemplateFields) {
  return apiJson<{ subject: string; html: string }>(
    `/api/platform/institutions/${tenantId}/mail-templates/preview`,
    { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input) },
  );
}
