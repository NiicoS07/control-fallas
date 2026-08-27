import { createCipheriv, createHash, createHmac, randomBytes } from 'crypto';
import { PushDeviceState, RolUsuario } from '@prisma/client';
import { ApiError } from './rest';
import type { AuthenticatedPrincipal } from '@/lib/auth/session';

export const PUSH_LEASE_MS = 24 * 60 * 60 * 1000;

export function requireActiveSupport(principal: AuthenticatedPrincipal): asserts principal is AuthenticatedPrincipal & { kind: 'USER'; role: 'SOPORTE_TECNICO' } {
  if (principal.kind !== 'USER' || principal.role !== RolUsuario.SOPORTE_TECNICO) {
    throw new ApiError(403, 'FORBIDDEN', 'Operacion reservada a soporte activo');
  }
}

export function parseExpected(body: Record<string, unknown>, allowAbsent = false) {
  const generation = body.expectedGeneration;
  const rowVersion = body.expectedRowVersion;
  if (allowAbsent && generation === null && rowVersion === null) return { generation: null, rowVersion: null };
  if (!Number.isInteger(generation) || (generation as number) < 1 || !Number.isInteger(rowVersion) || (rowVersion as number) < 1) {
    throw new ApiError(400, 'BAD_REQUEST', 'expectedGeneration y expectedRowVersion deben ser enteros positivos');
  }
  return { generation: generation as number, rowVersion: rowVersion as number };
}

export function validateInstallationId(value: unknown): string {
  if (typeof value !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)) {
    throw new ApiError(400, 'BAD_REQUEST', 'installationId debe ser UUID');
  }
  return value;
}

export function validateToken(value: unknown): string {
  if (typeof value !== 'string' || value.length < 1 || value.length > 4096) {
    throw new ApiError(400, 'BAD_REQUEST', 'token invalido');
  }
  return value;
}

export function tokenFingerprint(token: string): string {
  const dedupeKey = process.env.PUSH_DEVICE_DEDUPE_KEY || process.env.PUSH_DEVICE_ENCRYPTION_KEY || process.env.NEXTAUTH_SECRET;
  if (!dedupeKey) throw new Error('PUSH_DEVICE_DEDUPE_KEY no esta configurado');
  return createHmac('sha256', dedupeKey).update(token, 'utf8').digest('hex');
}

export function encryptPushToken(token: string): { ciphertext: string; keyGeneration: number } {
  const secret = process.env.PUSH_DEVICE_ENCRYPTION_KEY || process.env.NEXTAUTH_SECRET;
  if (!secret) throw new Error('PUSH_DEVICE_ENCRYPTION_KEY no esta configurado');
  const key = createHash('sha256').update(`push-device:${secret}`, 'utf8').digest();
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(token, 'utf8'), cipher.final()]);
  return {
    ciphertext: Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString('base64'),
    keyGeneration: Number(process.env.PUSH_DEVICE_KEY_GENERATION ?? '1'),
  };
}

export function assertSnapshot(device: { generation: number; rowVersion: number }, expected: { generation: number | null; rowVersion: number | null }): void {
  if (device.generation !== expected.generation || device.rowVersion !== expected.rowVersion) {
    throw new ApiError(409, 'DEVICE_VERSION_CONFLICT', 'La version del dispositivo cambio', {
      generation: device.generation,
      rowVersion: device.rowVersion,
    });
  }
}

export function activeDeviceData(now = new Date()) {
  return { state: PushDeviceState.ACTIVE, revokedAt: null, leaseExpiresAt: new Date(now.getTime() + PUSH_LEASE_MS) };
}
