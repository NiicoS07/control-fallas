import { createHash } from 'crypto';
import { Prisma } from '@prisma/client';
import { ApiError } from '@/lib/api/rest';
import type { CommandContext } from '@/lib/api/idempotency';
import type { SuperadminPrincipal } from '@/lib/auth/superadmin';
import { looksLikeSvg, sanitizeSvg, SvgSanitizeError } from './svg-sanitizer';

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
 * Canonical representation used for idempotency hashing: normalized fields
 * plus the logo's SHA-256 (never the raw multipart body, which is
 * non-deterministic across retries with the same logical content).
 */
export function canonicalBrandingBody(input: {
  expectedBrandingVersion: number | null;
  primaryColor: string;
  accentColor: string;
  secondaryColor: string;
  logoSha256: string | null;
}) {
  return {
    expectedBrandingVersion: input.expectedBrandingVersion,
    primaryColor: input.primaryColor,
    accentColor: input.accentColor,
    secondaryColor: input.secondaryColor,
    logoSha256: input.logoSha256,
  };
}

export type PublishBrandingInput = {
  tenantId: string;
  expectedBrandingVersion: number | null;
  primaryColor: string;
  accentColor: string;
  secondaryColor: string;
  logo: ValidatedLogo | null;
  actor: SuperadminPrincipal;
  actorName: string;
  actorEmail: string;
};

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
  if (input.logo) {
    const existingAsset = await tx.tenantBrandingAsset.findUnique({
      where: { tenantId_sha256: { tenantId: input.tenantId, sha256: input.logo.sha256 } },
    });
    if (existingAsset) {
      logoAssetId = existingAsset.id;
    } else {
      const created = await tx.tenantBrandingAsset.create({
        data: {
          tenantId: input.tenantId,
          sha256: input.logo.sha256,
          mimeType: input.logo.mimeType,
          bytes: Buffer.from(input.logo.bytes),
          byteLength: input.logo.byteLength,
        },
      });
      logoAssetId = created.id;
    }
  }

  const beforeSnapshot = existing
    ? {
      primaryColor: existing.primaryColor,
      accentColor: existing.accentColor,
      secondaryColor: existing.secondaryColor,
      logoSha256: existing.logoAssetId
        ? (await tx.tenantBrandingAsset.findUnique({ where: { id: existing.logoAssetId }, select: { sha256: true } }))?.sha256 ?? null
        : null,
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
      logoAssetId,
      version: 1,
    },
    update: {
      primaryColor: input.primaryColor,
      accentColor: input.accentColor,
      secondaryColor: input.secondaryColor,
      logoAssetId,
      version: { increment: 1 },
    },
  });

  const afterSnapshot = {
    primaryColor: saved.primaryColor,
    accentColor: saved.accentColor,
    secondaryColor: saved.secondaryColor,
    logoSha256: input.logo?.sha256 ?? beforeSnapshot?.logoSha256 ?? null,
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
