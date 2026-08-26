import type { PrismaClient, DeliverySink } from "@prisma/client";
import { Prisma } from "@prisma/client";

export type ClaimedDelivery = {
  id: string;
  eventId: string;
  tenantId: string;
  sink: DeliverySink;
  destinationKey: string;
  orderingKey: string;
  attempts: number;
  leaseOwner: string | null;
  leaseExpiresAt: Date | null;
};

export type ClaimOptions = {
  leaseOwner: string;
  batchSize?: number;
  leaseMs?: number;
  sink?: DeliverySink;
  tenantId?: string;
  /**
   * Dispatch is running/paused per sink independently from materialization:
   * a paused sink keeps accumulating materialized backlog rows but the
   * worker simply never claims them until it resumes. There is no separate
   * "dispatchState" table in this ticket's scope (that belongs to the
   * worker's own ops config in tickets 4/5); callers pass the current state
   * explicitly so claim() can honor "paused conserves backlog, never drops it".
   */
  running?: boolean;
};

const DEFAULT_LEASE_MS = 15_000;
const DEFAULT_BATCH_SIZE = 25;
const DEFAULT_MAX_ATTEMPTS = 8;

/**
 * Claims up to `batchSize` deliveries with `FOR UPDATE SKIP LOCKED`, honoring
 * FIFO per (sink,destinationKey,orderingKey): a delivery is only claimable if
 * no other PENDING/PROCESSING delivery for the same group has a lower
 * DomainEvent.aggregateVersion. This guarantees a later aggregate version is
 * never delivered ahead of an earlier one for the same destination, without
 * requiring an external queue.
 *
 * Additionally, dead-letter is blocking and alerts: if ANY delivery in the
 * same (sink,destinationKey,orderingKey) group is in DEAD_LETTER status, the
 * entire group is blocked from claiming (regardless of relative version)
 * until an operator explicitly resolves/requeues it.
 */
export async function claimNextDeliveries(
  prisma: PrismaClient,
  options: ClaimOptions,
): Promise<ClaimedDelivery[]> {
  if (options.running === false) return [];

  const batchSize = options.batchSize ?? DEFAULT_BATCH_SIZE;
  const leaseMs = options.leaseMs ?? DEFAULT_LEASE_MS;

  // Expiry is a terminal, non-retryable outcome. Mark it before the FIFO
  // claim so an expired FCM row cannot block later versions forever.
  await prisma.eventDelivery.updateMany({
    where: {
      status: { in: ["PENDING", "PROCESSING"] },
      expiresAt: { lte: new Date() },
      ...(options.sink ? { sink: options.sink } : {}),
      ...(options.tenantId ? { tenantId: options.tenantId } : {}),
    },
    data: {
      status: "FAILED",
      lastError: "DELIVERY_EXPIRED",
      leaseOwner: null,
      leaseExpiresAt: null,
    },
  });

  const rows = await prisma.$queryRaw<ClaimedDelivery[]>(Prisma.sql`
    WITH candidate AS (
      SELECT ed.id
      FROM "EventDelivery" ed
      JOIN "DomainEvent" de ON de."eventId" = ed."eventId"
      WHERE (ed.status = 'PENDING' OR (ed.status = 'PROCESSING' AND ed."leaseExpiresAt" < now()))
        AND ed."availableAt" <= now()
        AND (ed."expiresAt" IS NULL OR ed."expiresAt" > now())
        ${options.sink ? Prisma.sql`AND ed.sink = ${options.sink}::"DeliverySink"` : Prisma.empty}
        ${options.tenantId ? Prisma.sql`AND ed."tenantId" = ${options.tenantId}` : Prisma.empty}
        AND NOT EXISTS (
          SELECT 1
          FROM "EventDelivery" ed2
          JOIN "DomainEvent" de2 ON de2."eventId" = ed2."eventId"
          WHERE ed2.sink = ed.sink
            AND ed2."destinationKey" = ed."destinationKey"
            AND ed2."orderingKey" = ed."orderingKey"
            AND ed2.status IN ('PENDING', 'PROCESSING')
            AND de2."aggregateVersion" < de."aggregateVersion"
            AND ed2.id <> ed.id
        )
        AND NOT EXISTS (
          SELECT 1
          FROM "EventDelivery" ed3
          WHERE ed3.sink = ed.sink
            AND ed3."destinationKey" = ed."destinationKey"
            AND ed3."orderingKey" = ed."orderingKey"
            AND ed3.status = 'DEAD_LETTER'
            AND ed3.id <> ed.id
        )
      ORDER BY de."aggregateVersion" ASC, ed."createdAt" ASC
      LIMIT ${batchSize}
      FOR UPDATE OF ed SKIP LOCKED
    )
    UPDATE "EventDelivery" ed
    SET status = 'PROCESSING',
        "leaseOwner" = ${options.leaseOwner},
        "leaseExpiresAt" = now() + (${leaseMs}::text || ' milliseconds')::interval,
        attempts = ed.attempts + 1,
        "updatedAt" = now()
    FROM candidate
    WHERE ed.id = candidate.id
    RETURNING ed.id, ed."eventId", ed."tenantId", ed.sink, ed."destinationKey", ed."orderingKey", ed.attempts, ed."leaseOwner", ed."leaseExpiresAt";
  `);

  return rows;
}

export async function markDelivered(
  prisma: PrismaClient,
  deliveryId: string,
  leaseOwner: string,
): Promise<boolean> {
  const result = await prisma.eventDelivery.updateMany({
    where: { id: deliveryId, leaseOwner, status: "PROCESSING" },
    data: { status: "DELIVERED", deliveredAt: new Date(), leaseOwner: null, leaseExpiresAt: null },
  });
  return result.count === 1;
}

export type MarkFailedOptions = {
  maxAttempts?: number;
  backoffBaseMs?: number;
  backoffMaxMs?: number;
};

function backoffWithJitter(attempts: number, baseMs: number, maxMs: number): number {
  const exp = Math.min(maxMs, baseMs * 2 ** attempts);
  return Math.floor(exp / 2 + Math.random() * (exp / 2));
}

/**
 * Retries with exponential backoff + jitter up to `maxAttempts`, after which
 * the delivery becomes a terminal, alerting DEAD_LETTER row (never silently
 * dropped) per the at-least-once, dead-letter-blocks contract.
 */
export async function markFailed(
  prisma: PrismaClient,
  deliveryId: string,
  leaseOwner: string,
  error: string,
  options: MarkFailedOptions = {},
): Promise<"RETRY_SCHEDULED" | "DEAD_LETTER" | "NOT_OWNED"> {
  const maxAttempts = options.maxAttempts ?? DEFAULT_MAX_ATTEMPTS;
  const baseMs = options.backoffBaseMs ?? 1_000;
  const maxMs = options.backoffMaxMs ?? 5 * 60_000;

  const current = await prisma.eventDelivery.findUnique({ where: { id: deliveryId } });
  if (!current || current.leaseOwner !== leaseOwner || current.status !== "PROCESSING") {
    return "NOT_OWNED";
  }

  if (current.attempts >= maxAttempts) {
    await prisma.eventDelivery.updateMany({
      where: { id: deliveryId, leaseOwner, status: "PROCESSING" },
      data: { status: "DEAD_LETTER", lastError: error, leaseOwner: null, leaseExpiresAt: null },
    });
    return "DEAD_LETTER";
  }

  const delayMs = backoffWithJitter(current.attempts, baseMs, maxMs);
  await prisma.eventDelivery.updateMany({
    where: { id: deliveryId, leaseOwner, status: "PROCESSING" },
    data: {
      status: "PENDING",
      lastError: error,
      leaseOwner: null,
      leaseExpiresAt: null,
      availableAt: new Date(Date.now() + delayMs),
    },
  });
  return "RETRY_SCHEDULED";
}
