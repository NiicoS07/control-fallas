import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes } from 'crypto';

const TOKEN_KEY_ENV = 'AUTH_TOKEN_HMAC_SECRET';
const MAIL_KEY_ENV = 'AUTH_MAIL_ENCRYPTION_KEY';

function requiredSecret(name: string, fallbackName: string): string {
  const value = process.env[name];
  if (value) return value;

  // Local/test compatibility only. Production must use distinct keys so JWT,
  // token fingerprinting and mail encryption do not share key material.
  if (process.env.NODE_ENV !== 'production' && process.env[fallbackName]) {
    return `${name}:${process.env[fallbackName]}`;
  }
  throw new Error(`${name} no esta configurado`);
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function hashAuthToken(token: string): string {
  return createHmac('sha256', requiredSecret(TOKEN_KEY_ENV, 'NEXTAUTH_SECRET'))
    .update(token, 'utf8')
    .digest('hex');
}

export function anonymousPrincipalId(subject: string): string {
  return createHmac('sha256', requiredSecret(TOKEN_KEY_ENV, 'NEXTAUTH_SECRET'))
    .update(`anonymous:${subject}`, 'utf8')
    .digest('hex');
}

function mailKey(): Buffer {
  return createHash('sha256')
    .update(requiredSecret(MAIL_KEY_ENV, 'NEXTAUTH_SECRET'), 'utf8')
    .digest();
}

export function encryptAuthToken(token: string): { ciphertext: string; keyGeneration: number } {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', mailKey(), iv);
  const encrypted = Buffer.concat([cipher.update(token, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    ciphertext: Buffer.concat([iv, tag, encrypted]).toString('base64'),
    keyGeneration: Number(process.env.AUTH_MAIL_KEY_GENERATION ?? '1'),
  };
}

export function decryptAuthToken(ciphertext: string): string {
  const bytes = Buffer.from(ciphertext, 'base64');
  if (bytes.length < 29) throw new Error('Ciphertext de token invalido');
  const iv = bytes.subarray(0, 12);
  const tag = bytes.subarray(12, 28);
  const encrypted = bytes.subarray(28);
  const decipher = createDecipheriv('aes-256-gcm', mailKey(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
}

