export type TenantStatus = 'PREPARATION' | 'ACTIVE' | 'SUSPENDED' | 'ARCHIVED';
export type QuotaAlertLevel = 'NORMAL' | 'WARNING' | 'AT_LIMIT' | 'OVER_QUOTA';
export type PrimaryAdminState = 'NONE' | 'INVITED' | 'ACTIVE' | 'DISABLED';
export type ReadinessField = 'branding' | 'quota' | 'onboarding';

export type InstitutionListItem = {
  id: string;
  slug: string;
  nombre: string;
  status: TenantStatus;
  version: number;
  statusChangedAt: string;
  updatedAt: string;
  primaryAdmin: { id: string; email: string; nombre: string; accountState: string } | null;
  primaryAdminState: PrimaryAdminState;
  quotaAlert: QuotaAlertLevel | null;
};

export type InstitutionsResumen = {
  byStatus: Record<TenantStatus, number>;
  pendingPrimaryAdmin: number;
};

export type InstitutionListResponse = {
  items: InstitutionListItem[];
  total: number;
  page: number;
  pageSize: number;
  resumen: InstitutionsResumen;
};

export type QuotaLimits = {
  maxAdmins: number;
  maxSupportUsers: number;
  maxEquipment: number;
  maxSpaces: number;
};

export type QuotaUsage = {
  admins: number;
  supportUsers: number;
  equipment: number;
  spaces: number;
};

export type QuotaAlerts = {
  admins: QuotaAlertLevel;
  supportUsers: QuotaAlertLevel;
  equipment: QuotaAlertLevel;
  spaces: QuotaAlertLevel;
};

export type InstitutionDetail = {
  id: string;
  slug: string;
  nombre: string;
  status: TenantStatus;
  version: number;
  accessEpoch: number;
  provisionedAt: string | null;
  firstActivatedAt: string | null;
  statusChangedAt: string;
  readiness: { ready: boolean; missing: ReadinessField[] };
  branding: {
    primaryColor: string;
    accentColor: string;
    secondaryColor: string;
    logoFondoActivo: boolean;
    logoFondoColor: string;
    // Padding/redondeo/tamaño por superficie del logo (ticket
    // branding-logo-botones): ver packages/shared/branding/logo.ts.
    logoPadding: number;
    logoRadiusPercent: number;
    logoSizeWeb: number;
    logoSizeDesktop: number;
    logoAssetId: string | null;
    logoMimeType: string | null;
    logoPngAssetId: string | null;
    // Apariencia avanzada (ticket tema-editor): navbar/footer/botones. `null`
    // o ausente: ninguna institución anterior a este ticket lo tenía, se
    // deriva todo de los 3 colores de arriba (ver `resolveTheme`).
    theme: import("@control-fallas/shared").TenantTheme | null;
    version: number;
    publishedAt: string;
  } | null;
  quotas: (QuotaLimits & { version: number; usage: QuotaUsage; alerts: QuotaAlerts }) | null;
  onboarding: {
    email: string;
    nombre: string;
    apellido: string;
    rut: string;
    telefono: string;
    version: number;
  } | null;
  primaryAdmin: { id: string; email: string; nombre: string; apellido: string; accountState: string } | null;
};

export const STATUS_LABELS: Record<TenantStatus, string> = {
  PREPARATION: 'En preparación',
  ACTIVE: 'Activo',
  SUSPENDED: 'Suspendido',
  ARCHIVED: 'Archivado',
};

export const PRIMARY_ADMIN_STATE_LABELS: Record<PrimaryAdminState, string> = {
  NONE: 'Sin administrador',
  INVITED: 'Invitación pendiente',
  ACTIVE: 'Activo',
  DISABLED: 'Desactivado',
};

export const QUOTA_ALERT_LABELS: Record<QuotaAlertLevel, string> = {
  NORMAL: 'Normal',
  WARNING: 'Advertencia',
  AT_LIMIT: 'En el límite',
  OVER_QUOTA: 'Sobrecuota',
};

export const READINESS_LABELS: Record<ReadinessField, string> = {
  branding: 'Branding',
  quota: 'Cuotas',
  onboarding: 'Administrador principal',
};

export type AdminAccountState = 'INVITED' | 'ACTIVE' | 'DISABLED';

export type AdminInvitationInfo = {
  status: string;
  expiresAt: string;
  sentAt: string | null;
} | null;

export type AdminListItem = {
  id: string;
  email: string;
  nombre: string;
  apellido: string | null;
  telefono: string;
  accountState: AdminAccountState;
  emailVerificado: boolean;
  isPrimary: boolean;
  version: number;
  authEpoch: number;
  ultimoAcceso: string | null;
  createdAt: string;
  invitation: AdminInvitationInfo;
};

export type AdminsResponse = {
  admins: AdminListItem[];
  primaryAdminId: string | null;
  quota: { dimension: 'ADMINS'; usage: number; limit: number | null };
};

/**
 * Derived label for the visible admin lifecycle states from Core Flows §6:
 * "Invitación pendiente" vs "Invitación vencida" both persist as
 * accountState INVITED — the distinction is whether the activation token
 * (via the invitation's expiresAt) has already passed.
 */
export function adminVisibleState(admin: AdminListItem): 'PENDING' | 'EXPIRED' | 'ACTIVE' | 'DISABLED' {
  if (admin.accountState === 'ACTIVE') return 'ACTIVE';
  if (admin.accountState === 'DISABLED') return 'DISABLED';
  const expired = admin.invitation ? new Date(admin.invitation.expiresAt).getTime() < Date.now() : false;
  return expired ? 'EXPIRED' : 'PENDING';
}

export const ADMIN_VISIBLE_STATE_LABELS: Record<ReturnType<typeof adminVisibleState>, string> = {
  PENDING: 'Invitación pendiente',
  EXPIRED: 'Invitación vencida',
  ACTIVE: 'Activa',
  DISABLED: 'Desactivada',
};

export type QuotasResponse = {
  tenantId: string;
  version: number | null;
  limits: QuotaLimits | null;
  usage: QuotaUsage;
  alerts: QuotaAlerts | null;
};

export type ActivityRow = {
  id: string;
  createdAt: string;
  tenantId: string;
  tenantNombre: string | null;
  tenantSlug: string | null;
  actorUserId: string;
  actorName: string;
  actorEmail: string;
  action: string;
  entityType: string;
  entityId: string;
  reason: string | null;
  beforeSnapshot: unknown;
  afterSnapshot: unknown;
};

export type ActivityListResponse = {
  items: ActivityRow[];
  nextCursor: string | null;
};

export type MailTemplateType = 'ACTIVATION' | 'RESET_PASSWORD';

export type MailTemplateFields = {
  subject: string;
  greeting: string;
  body: string;
  buttonText: string;
  footer: string;
};

export type MailTemplateRow = MailTemplateFields & { version: number };

export type MailTemplatesResponse = {
  tenantId: string;
  templates: Record<MailTemplateType, MailTemplateRow | null>;
  variables: Record<MailTemplateType, string[]>;
};

export const MAIL_TEMPLATE_LABELS: Record<MailTemplateType, string> = {
  ACTIVATION: 'Activación de cuenta',
  RESET_PASSWORD: 'Restablecer contraseña',
};
