import { AuthMailDelivery, AuthMailStatus, AuthMailTemplate, Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { decryptAuthToken } from './crypto';

const LEASE_MS = 15_000;
const RETRY_BASE_MS = 5_000;
const RETRY_MAX_MS = 30 * 60_000;

// Exponential backoff so a persistent send failure (e.g. the SMTP provider
// rate-limiting or blocking the account) cannot turn the drain loop into a
// busy retry that hammers the provider and prolongs the block.
function retryDelayMs(attempts: number): number {
  return Math.min(RETRY_BASE_MS * 2 ** Math.max(0, attempts - 1), RETRY_MAX_MS);
}

export type AuthMailAdapter = {
  send(input: {
    deliveryId: string;
    template: AuthMailTemplate;
    recipient: string;
    token: string;
    expiresAt: Date;
    /// RF046: contenido ya congelado al encolar (ver materializeAuthMail);
    /// null significa "sin plantilla propia", usar los textos fijos de siempre.
    mailContentSnapshot: Prisma.JsonValue | null;
  }): Promise<void>;
};

export async function claimAuthMailDelivery(
  workerId: string,
  now = new Date(),
): Promise<AuthMailDelivery | null> {
  return prisma.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<AuthMailDelivery[]>(Prisma.sql`
      SELECT * FROM "AuthMailDelivery"
      WHERE (
        ("status" = 'PENDING' AND ("leaseExpiresAt" IS NULL OR "leaseExpiresAt" < ${now}))
        OR ("status" = 'PROCESSING' AND "leaseExpiresAt" < ${now})
      )
      ORDER BY "createdAt" ASC
      FOR UPDATE SKIP LOCKED
      LIMIT 1
    `);
    const row = rows[0];
    if (!row) return null;
    if (row.expiresAt <= now) {
      await tx.authMailDelivery.update({
        where: { id: row.id },
        data: {
          status: AuthMailStatus.EXPIRED,
          tokenCiphertext: null,
          leaseOwner: null,
          leaseExpiresAt: null,
        },
      });
      return null;
    }
    return tx.authMailDelivery.update({
      where: { id: row.id },
      data: {
        status: AuthMailStatus.PROCESSING,
        attempts: { increment: 1 },
        leaseOwner: workerId,
        leaseExpiresAt: new Date(now.getTime() + LEASE_MS),
      },
    });
  });
}

export async function dispatchOneAuthMail(
  workerId: string,
  adapter: AuthMailAdapter,
): Promise<boolean> {
  const delivery = await claimAuthMailDelivery(workerId);
  if (!delivery) return false;
  if (!delivery.tokenCiphertext) {
    await prisma.authMailDelivery.update({
      where: { id: delivery.id },
      data: {
        status: AuthMailStatus.FAILED,
        leaseOwner: null,
        leaseExpiresAt: null,
        lastError: 'TOKEN_CIPHERTEXT_MISSING',
      },
    });
    return true;
  }

  try {
    const token = decryptAuthToken(delivery.tokenCiphertext);
    await adapter.send({
      deliveryId: delivery.id,
      template: delivery.template,
      recipient: delivery.recipient,
      token,
      expiresAt: delivery.expiresAt,
      mailContentSnapshot: delivery.mailContentSnapshot,
    });
    await prisma.authMailDelivery.updateMany({
      where: { id: delivery.id, status: AuthMailStatus.PROCESSING, leaseOwner: workerId },
      data: {
        status: AuthMailStatus.SENT,
        sentAt: new Date(),
        tokenCiphertext: null,
        leaseOwner: null,
        leaseExpiresAt: null,
        lastError: null,
      },
    });
  } catch (error) {
    const expired = delivery.expiresAt <= new Date();
    await prisma.authMailDelivery.updateMany({
      where: { id: delivery.id, status: AuthMailStatus.PROCESSING, leaseOwner: workerId },
      data: {
        status: expired ? AuthMailStatus.EXPIRED : AuthMailStatus.PENDING,
        tokenCiphertext: expired ? null : delivery.tokenCiphertext,
        leaseOwner: null,
        // Reused as a "retry not before" gate while PENDING: without this,
        // a persistent failure gets re-claimed by the drain loop instantly
        // and retries in a tight busy loop (this took down Gmail SMTP once).
        leaseExpiresAt: expired
          ? null
          : new Date(Date.now() + retryDelayMs(delivery.attempts)),
        lastError: error instanceof Error ? error.message.slice(0, 1000) : 'MAIL_ADAPTER_ERROR',
      },
    });
  }
  return true;
}
