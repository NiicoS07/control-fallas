import { createHash } from 'crypto';
import { Prisma } from '@prisma/client';
import { ApiError } from '@/lib/api/rest';
import type { CommandContext } from '@/lib/api/idempotency';
import type { SuperadminPrincipal } from '@/lib/auth/superadmin';
import { looksLikeSvg, sanitizeSvg, SvgSanitizeError } from './svg-sanitizer';
import { parsePngStructure } from './png-validator';
import { MAX_LOGO_PNG_DIMENSION } from './logo-png-limits';
import { validateTenantTheme, type TenantTheme } from '@control-fallas/shared';
import {
  isValidLogoPadding,
  isValidLogoRadiusPercent,
  isValidLogoSizeDesktop,
  isValidLogoSizeWeb,
  LOGO_PADDING_DEFAULT,
  LOGO_RADIUS_PERCENT_DEFAULT,
  LOGO_SIZE_DESKTOP_DEFAULT,
  LOGO_SIZE_WEB_DEFAULT,
} from '@control-fallas/shared';

export { MAX_LOGO_PNG_DIMENSION };

const MAX_LOGO_BYTES = 512 * 1024;

const ALLOWED_MIME_TYPES = new Set(['image/png', 'image/webp', 'image/svg+xml']);

const HEX_COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;

/**
 * Magic-byte sniffing, not trusted client Content-Type: PNG/WebP/SVG are the
 * allowed formats, so the stored mimeType must reflect what the bytes actually
 * are. SVG carries script/content surface, so it is never stored as uploaded:
 * validateLogoFile() runs it through the allowlist sanitizer first.
 */
function detectImageMimeType(bytes: Uint8Array): string | null {
  if (
    bytes.length >= 8
    && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47
    && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a
  ) {
    return 'image/png';
  }
  if (
    bytes.length >= 12
    && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46
    && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50
  ) {
    return 'image/webp';
  }
  if (looksLikeSvg(bytes)) return 'image/svg+xml';
  return null;
}

export function validateHexColor(value: unknown, field: string): string {
  if (typeof value !== 'string' || !HEX_COLOR_PATTERN.test(value)) {
    throw new ApiError(400, 'BAD_REQUEST', `${field} debe ser un color hex #RRGGBB`);
  }
  return value;
}

/** Parsea un booleano de FormData ("true"/"false"); ausente o vacío cae al valor por defecto. */
export function parseBooleanFormField(value: unknown, field: string, fallback: boolean): boolean {
  if (value === null || value === undefined) return fallback;
  const str = String(value).trim().toLowerCase();
  if (str === '') return fallback;
  if (str === 'true') return true;
  if (str === 'false') return false;
  throw new ApiError(400, 'BAD_REQUEST', `${field} debe ser true o false`);
}

/**
 * Parsea un entero de FormData validado con `isValid` (rangos estrictos de
 * packages/shared/branding/logo.ts); ausente o vacío cae al valor por
 * defecto, igual patrón que parseBooleanFormField.
 */
export function parseRangedIntFormField(
  value: unknown,
  field: string,
  fallback: number,
  isValid: (value: unknown) => boolean,
): number {
  if (value === null || value === undefined) return fallback;
  const str = String(value).trim();
  if (str === '') return fallback;
  if (!/^-?\d+$/.test(str)) throw new ApiError(400, 'BAD_REQUEST', `${field} debe ser un entero`);
  const parsed = Number(str);
  if (!isValid(parsed)) throw new ApiError(400, 'BAD_REQUEST', `${field} fuera de rango`);
  return parsed;
}

/**
 * `undefined`: el PUT no trajo el campo `theme` (conservar lo publicado, igual
 * que logoFondoActivo). `null`: limpia la personalización (todo vuelve a
 * derivarse). Cualquier otro valor se parsea como JSON y se valida de forma
 * estricta con `validateTenantTheme` — claves desconocidas o valores que no
 * sean un hex de 6 dígitos se rechazan, para que el tema no sea una puerta a
 * inyectar CSS.
 */
export function parseThemeFormField(value: unknown): TenantTheme | null | undefined {
  if (value === null || value === undefined) return undefined;
  const str = String(value).trim();
  if (str === '') return undefined;
  if (str === 'null') return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(str);
  } catch {
    throw new ApiError(400, 'BAD_REQUEST', 'theme debe ser JSON válido');
  }
  const result = validateTenantTheme(parsed);
  if (!result.ok) {
    throw new ApiError(400, 'BAD_REQUEST', `theme invalido: ${result.error}`);
  }
  return result.value;
}

export function validateExpectedBrandingVersion(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string' && /^\d+$/.test(value)) return Number(value);
  if (typeof value === 'number' && Number.isInteger(value) && value >= 1) return value;
  throw new ApiError(400, 'BAD_REQUEST', 'expectedBrandingVersion debe ser null o un entero >= 1');
}

export type ValidatedLogo = {
  bytes: Uint8Array;
  mimeType: string;
  sha256: string;
  byteLength: number;
};

export async function validateLogoFile(file: File): Promise<ValidatedLogo> {
  if (file.size > MAX_LOGO_BYTES) {
    throw new ApiError(400, 'BAD_REQUEST', `El logo excede el limite de ${MAX_LOGO_BYTES} bytes`);
  }
  const arrayBuffer = await file.arrayBuffer();
  const bytes = new Uint8Array(arrayBuffer);
  if (bytes.length > MAX_LOGO_BYTES) {
    throw new ApiError(400, 'BAD_REQUEST', `El logo excede el limite de ${MAX_LOGO_BYTES} bytes`);
  }
  const detected = detectImageMimeType(bytes);
  if (!detected || !ALLOWED_MIME_TYPES.has(detected)) {
    throw new ApiError(400, 'BAD_REQUEST', 'El logo debe ser PNG, WebP o SVG');
  }
  let finalBytes: Uint8Array = bytes;
  if (detected === 'image/svg+xml') {
    try {
      finalBytes = sanitizeSvg(bytes);
    } catch (error) {
      if (error instanceof SvgSanitizeError) throw new ApiError(400, 'BAD_REQUEST', `SVG no valido: ${error.message}`);
      throw error;
    }
  }
  // The hash covers the stored (sanitized) bytes so dedupe and idempotency match what is served.
  const sha256 = createHash('sha256').update(finalBytes).digest('hex');
  return { bytes: finalBytes, mimeType: detected, sha256, byteLength: finalBytes.length };
}

/**
 * Validates the browser-rasterized PNG variant of the logo (`logoPng`).
 * Unlike `validateLogoFile`, this always requires PNG: signature + full
 * chunk structure (`parsePngStructure`, which checks CRC32 per chunk and
 * that IHDR/IDAT/IEND are present and well-formed), a byte-size ceiling and
 * a max side in pixels — the server never trusts the client's rasterization
 * beyond these structural checks.
 */
export async function validatePngVariantFile(file: File): Promise<ValidatedLogo> {
  if (file.size > MAX_LOGO_BYTES) {
    throw new ApiError(400, 'BAD_REQUEST', `La variante PNG excede el limite de ${MAX_LOGO_BYTES} bytes`);
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes.length > MAX_LOGO_BYTES) {
    throw new ApiError(400, 'BAD_REQUEST', `La variante PNG excede el limite de ${MAX_LOGO_BYTES} bytes`);
  }
  const info = parsePngStructure(bytes);
  if (!info) {
    throw new ApiError(400, 'BAD_REQUEST', 'La variante PNG no es un PNG valido o esta corrupta');
  }
  if (info.width > MAX_LOGO_PNG_DIMENSION || info.height > MAX_LOGO_PNG_DIMENSION) {
    throw new ApiError(400, 'BAD_REQUEST', `La variante PNG excede ${MAX_LOGO_PNG_DIMENSION}px de lado`);
  }
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  return { bytes, mimeType: 'image/png', sha256, byteLength: bytes.length };
}

/**
 * Canonical representation used for idempotency hashing: normalized fields
 * plus the logo's SHA-256 (never the raw multipart body, which is
 * non-deterministic across retries with the same logical content).
 */
export function canonicalBrandingBody(input: {
  expectedBrandingVersion: number | null;
  primaryColor: string;
  accentColor: string;
  secondaryColor: string;
  logoFondoActivo: boolean | undefined;
  logoFondoColor: string | undefined;
  logoPadding: number | undefined;
  logoRadiusPercent: number | undefined;
  logoSizeWeb: number | undefined;
  logoSizeDesktop: number | undefined;
  logoSha256: string | null;
  logoPngSha256: string | null;
  theme: TenantTheme | null | undefined;
}) {
  return {
    expectedBrandingVersion: input.expectedBrandingVersion,
    primaryColor: input.primaryColor,
    accentColor: input.accentColor,
    secondaryColor: input.secondaryColor,
    logoFondoActivo: input.logoFondoActivo,
    logoFondoColor: input.logoFondoColor,
    logoPadding: input.logoPadding,
    logoRadiusPercent: input.logoRadiusPercent,
    logoSizeWeb: input.logoSizeWeb,
    logoSizeDesktop: input.logoSizeDesktop,
    logoSha256: input.logoSha256,
    logoPngSha256: input.logoPngSha256,
    theme: input.theme,
  };
}

export type PublishBrandingInput = {
  tenantId: string;
  expectedBrandingVersion: number | null;
  primaryColor: string;
  accentColor: string;
  secondaryColor: string;
  /// Ausente (vs. `false`/un hex): el PUT no trajo el campo. A diferencia de
  /// los demás colores, no cae a un default fijo — conserva lo ya publicado
  /// (igual que `logoAssetId`/`logoPngAssetId` más abajo), para que un PUT
  /// que no lo manda no apague un fondo ya encendido.
  logoFondoActivo: boolean | undefined;
  logoFondoColor: string | undefined;
  /// Padding/redondeo/tamaño por superficie del logo (ticket
  /// branding-logo-botones): mismo patrón de "ausente conserva lo
  /// publicado" que logoFondoActivo/logoFondoColor arriba.
  logoPadding: number | undefined;
  logoRadiusPercent: number | undefined;
  logoSizeWeb: number | undefined;
  logoSizeDesktop: number | undefined;
  /// Igual patrón que logoFondoActivo/logoFondoColor: `undefined` conserva
  /// el tema ya publicado; `null` lo limpia (todo vuelve a derivarse); un
  /// valor ya conserva el resultado de `parseThemeFormField`/`validateTenantTheme`.
  theme: TenantTheme | null | undefined;
  logo: ValidatedLogo | null;
  /// Variante PNG rasterizada en el navegador. Requerida por la ruta cuando
  /// `logo` no es ya PNG; también puede venir sola (sin `logo`) para generar
  /// la variante de un logo SVG publicado antes de que existiera este campo.
  logoPng: ValidatedLogo | null;
  actor: SuperadminPrincipal;
  actorName: string;
  actorEmail: string;
};

async function upsertBrandingAsset(
  tx: Prisma.TransactionClient,
  tenantId: string,
  validated: ValidatedLogo,
): Promise<string> {
  const existingAsset = await tx.tenantBrandingAsset.findUnique({
    where: { tenantId_sha256: { tenantId, sha256: validated.sha256 } },
  });
  if (existingAsset) return existingAsset.id;
  const created = await tx.tenantBrandingAsset.create({
    data: {
      tenantId,
      sha256: validated.sha256,
      mimeType: validated.mimeType,
      bytes: Buffer.from(validated.bytes),
      byteLength: validated.byteLength,
    },
  });
  return created.id;
}

export async function publishBranding(
  tx: Prisma.TransactionClient,
  context: CommandContext,
  input: PublishBrandingInput,
) {
  const tenant = await tx.tenant.findUnique({ where: { id: input.tenantId } });
  if (!tenant) throw new ApiError(404, 'NOT_FOUND', 'Institucion no encontrada');

  const existing = await tx.tenantBranding.findUnique({ where: { tenantId: input.tenantId } });
  const currentVersion = existing?.version ?? null;
  if (input.expectedBrandingVersion !== currentVersion) {
    throw new ApiError(
      409,
      'BRANDING_VERSION_CONFLICT',
      'El branding publicado cambio desde la lectura',
      { currentVersion },
    );
  }

  let logoAssetId = existing?.logoAssetId ?? null;
  let logoPngAssetId = existing?.logoPngAssetId ?? null;
  // Mismo patrón que los assets de arriba: un PUT que no trae el campo
  // conserva lo ya publicado, en vez de apagar/blanquear el fondo.
  const logoFondoActivo = input.logoFondoActivo ?? existing?.logoFondoActivo ?? false;
  const logoFondoColor = input.logoFondoColor ?? existing?.logoFondoColor ?? '#FFFFFF';
  const logoPadding = input.logoPadding ?? existing?.logoPadding ?? LOGO_PADDING_DEFAULT;
  const logoRadiusPercent = input.logoRadiusPercent ?? existing?.logoRadiusPercent ?? LOGO_RADIUS_PERCENT_DEFAULT;
  const logoSizeWeb = input.logoSizeWeb ?? existing?.logoSizeWeb ?? LOGO_SIZE_WEB_DEFAULT;
  const logoSizeDesktop = input.logoSizeDesktop ?? existing?.logoSizeDesktop ?? LOGO_SIZE_DESKTOP_DEFAULT;
  // Mismo patrón: `theme` ausente en el PUT conserva el tema ya publicado
  // (sea cual sea); solo un `theme` explícito (objeto validado o `null` para
  // limpiarlo) lo reemplaza.
  const theme: TenantTheme | null = input.theme === undefined
    ? ((existing?.theme as unknown as TenantTheme | null | undefined) ?? null)
    : input.theme;

  if (input.logo) {
    logoAssetId = await upsertBrandingAsset(tx, input.tenantId, input.logo);
    // Un logo original ya PNG es su propia variante: no se duplica. Si el
    // nuevo logo no es PNG, la variante vieja (del logo anterior) queda
    // obsoleta hasta que `input.logoPng` la reemplace más abajo — la ruta
    // exige que venga junto con un `logo` no-PNG, así que nunca queda
    // temporalmente desalineada con lo que de verdad se guarda.
    logoPngAssetId = input.logo.mimeType === 'image/png' ? logoAssetId : null;
  }

  if (input.logoPng) {
    if (!logoAssetId) {
      throw new ApiError(400, 'BAD_REQUEST', 'No hay logo publicado para asociar la variante PNG');
    }
    logoPngAssetId = await upsertBrandingAsset(tx, input.tenantId, input.logoPng);
  }

  const resolveSha256 = async (assetId: string | null) => {
    if (!assetId) return null;
    return (await tx.tenantBrandingAsset.findUnique({ where: { id: assetId }, select: { sha256: true } }))?.sha256 ?? null;
  };

  const beforeSnapshot = existing
    ? {
      primaryColor: existing.primaryColor,
      accentColor: existing.accentColor,
      secondaryColor: existing.secondaryColor,
      logoFondoActivo: existing.logoFondoActivo,
      logoFondoColor: existing.logoFondoColor,
      logoPadding: existing.logoPadding,
      logoRadiusPercent: existing.logoRadiusPercent,
      logoSizeWeb: existing.logoSizeWeb,
      logoSizeDesktop: existing.logoSizeDesktop,
      logoSha256: await resolveSha256(existing.logoAssetId),
      logoPngSha256: await resolveSha256(existing.logoPngAssetId),
      theme: existing.theme,
      version: existing.version,
    }
    : null;

  const saved = await tx.tenantBranding.upsert({
    where: { tenantId: input.tenantId },
    create: {
      tenantId: input.tenantId,
      primaryColor: input.primaryColor,
      accentColor: input.accentColor,
      secondaryColor: input.secondaryColor,
      logoFondoActivo,
      logoFondoColor,
      logoPadding,
      logoRadiusPercent,
      logoSizeWeb,
      logoSizeDesktop,
      logoAssetId,
      logoPngAssetId,
      theme: theme === null ? Prisma.JsonNull : (theme as unknown as Prisma.InputJsonValue),
      version: 1,
    },
    update: {
      primaryColor: input.primaryColor,
      accentColor: input.accentColor,
      secondaryColor: input.secondaryColor,
      logoFondoActivo,
      logoFondoColor,
      logoPadding,
      logoRadiusPercent,
      logoSizeWeb,
      logoSizeDesktop,
      logoAssetId,
      logoPngAssetId,
      theme: theme === null ? Prisma.JsonNull : (theme as unknown as Prisma.InputJsonValue),
      version: { increment: 1 },
    },
  });

  const afterSnapshot = {
    primaryColor: saved.primaryColor,
    accentColor: saved.accentColor,
    secondaryColor: saved.secondaryColor,
    logoFondoActivo: saved.logoFondoActivo,
    logoFondoColor: saved.logoFondoColor,
    logoPadding: saved.logoPadding,
    logoRadiusPercent: saved.logoRadiusPercent,
    logoSizeWeb: saved.logoSizeWeb,
    logoSizeDesktop: saved.logoSizeDesktop,
    logoSha256: input.logo?.sha256 ?? beforeSnapshot?.logoSha256 ?? null,
    logoPngSha256: input.logoPng?.sha256 ?? (input.logo?.mimeType === 'image/png' ? input.logo.sha256 : null) ?? beforeSnapshot?.logoPngSha256 ?? null,
    theme: saved.theme,
    version: saved.version,
  };

  await tx.platformAuditLog.create({
    data: {
      tenantId: input.tenantId,
      actorUserId: input.actor.id,
      actorName: input.actorName,
      actorEmail: input.actorEmail,
      commandId: context.commandId,
      action: 'platform.branding.publish',
      entityType: 'TenantBranding',
      entityId: input.tenantId,
      beforeSnapshot: beforeSnapshot ?? Prisma.JsonNull,
      afterSnapshot,
    },
  });

  return saved;
}
