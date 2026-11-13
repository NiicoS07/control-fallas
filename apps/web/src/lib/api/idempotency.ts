import { createHash, randomUUID } from 'crypto';
import { IdempotencyStatus, PrincipalKind, Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import {
  ApiError,
  createRequestMeta,
  errorOutcome,
  responseFromOutcome,
  StoredHttpOutcome,
} from './rest';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
const CLAIM_LEASE_MS = 30 * 1000;

// Reintento de la transaccion Serializable ante contencion real. Backoff
// exponencial con jitter total para romper el efecto manada: sin esto, varios
// comandos que chocan en el mismo commit vuelven a chocar en el reintento
// inmediato siguiente porque reintentan todos a la vez. Diagnosticado
// reproduciendo N creaciones de ticket simultaneas: a escala chica, contra un
// Postgres efimero con log_lock_waits, el log mostro "could not serialize
// access due to read/write dependencies" (40001/P2034, no un deadlock
// clasico) -- cada ticket.create escribe EventDelivery en los mismos destinos
// compartidos del tenant (role:admin, role:support, tickets:list), asi que
// bajo Serializable cualquier par de creaciones concurrentes en el mismo
// tenant puede chocar ahi aunque sus equipos no se toquen. A la escala real
// de la prueba de carga (100 credenciales, next start en produccion, CPU
// compartida) aparecio ademas un segundo modo: un intento individual puede
// superar el timeout de transaccion interactiva de Prisma (5000ms por
// defecto) bajo contencion sostenida, y eso se reporta como P2028
// (TransactionManagerError: "Transaction already closed: ... cannot be
// executed on an expired transaction"), una clase de error distinta de
// PrismaClientKnownRequestError que el filtro original (solo P2034) dejaba
// pasar crudo. Reintentarlo es seguro: Prisma hace rollback completo de la
// transaccion expirada antes de reportar el error, nunca deja nada a medio
// commitear. En la prueba de carga de pico (100 credenciales) esto se vio
// como 43% de 500 en ticket.create. 12 intentos resuelven la gran mayoria; lo
// que sigue chocando tras agotarlos cae a un 503 limpio (ver mas abajo),
// nunca a un 500.
//
// Esta politica es global por defecto, pero algunas rutas no encajan: hacen
// trabajo secuencial inherentemente lento dentro del mismo `tx` (clonar un
// catalogo fila por fila para remapear FKs, emitir cientos de DomainEvent de
// una creacion por lote) que puede acercarse o superar el timeout de
// transaccion de Prisma **sin que haya ninguna contencion real que resolver
// reintentando**. Para esas rutas, `IdempotentCommandInput.retryPolicy`
// permite subir `txTimeoutMs` (la operacion simplemente necesita mas tiempo)
// y desactivar `retryOnTxTimeout` (reintentar un P2028 asi solo duplica el
// costo sin cambiar el resultado: la segunda pasada vuelve a tardar lo mismo
// haciendo el mismo trabajo desde cero). Ver platform/institutions/[id]/
// activate/route.ts y equipos_api/lote/route.ts.
const DEFAULT_RETRY_ATTEMPTS = 12;
const RETRY_BACKOFF_BASE_MS = 25;
const RETRY_BACKOFF_CAP_MS = 800;
const DEFAULT_RETRY_WALL_CLOCK_BUDGET_MS = 6_000;
// Mismo valor que Prisma usa por defecto cuando no se pasa `timeout`
// explicito a `$transaction`; se nombra aqui para que quede expuesto como
// parte de la politica configurable en vez de un default implicito del motor.
const DEFAULT_TX_TIMEOUT_MS = 5_000;

export type RetryPolicy = {
  /** Tope de intentos de la transaccion completa (claim + commando + outbox). */
  maxAttempts?: number;
  /**
   * Tope de tiempo total ya gastado reintentando, ademas del tope de
   * intentos: un solo ciclo P2028 puede costar por si solo el timeout
   * completo de la transaccion, asi que el conteo de intentos no basta para
   * acotar la latencia si varios ciclos caros se encadenan.
   */
  wallClockBudgetMs?: number;
  /** `timeout` que recibe `prisma.$transaction` (ms de pared por intento). */
  txTimeoutMs?: number;
  /**
   * Si una ruta sabe que su propio trabajo (no la contencion con otros
   * requests) puede agotar `txTimeoutMs`, debe poner esto en `false`: un
   * P2028 ahi no es "intenta de nuevo", es "esta operacion necesita mas
   * `txTimeoutMs`". Reintentarlo solo repite el mismo trabajo lento desde
   * cero. Default `true` (el caso comun: P2028 bajo contencion real).
   */
  retryOnTxTimeout?: boolean;
};

type ResolvedRetryPolicy = Required<RetryPolicy>;

const DEFAULT_RETRY_POLICY: ResolvedRetryPolicy = {
  maxAttempts: DEFAULT_RETRY_ATTEMPTS,
  wallClockBudgetMs: DEFAULT_RETRY_WALL_CLOCK_BUDGET_MS,
  txTimeoutMs: DEFAULT_TX_TIMEOUT_MS,
  retryOnTxTimeout: true,
};

function resolveRetryPolicy(override?: RetryPolicy): ResolvedRetryPolicy {
  return { ...DEFAULT_RETRY_POLICY, ...override };
}

type ErrorClassification = 'serialization_conflict' | 'tx_timeout' | 'pool_timeout' | 'unknown';

function classifyPrismaError(error: unknown): ErrorClassification {
  const code = (error as { code?: unknown } | null)?.code;
  if (code === 'P2034') return 'serialization_conflict';
  // Raw row locks and trigger queries expose PostgreSQL SQLSTATE via P2010,
  // instead of Prisma's ORM-level P2034. They need the same whole-tx retry.
  const sqlState = (error as { meta?: { code?: unknown } } | null)?.meta?.code;
  if (code === 'P2010' && (sqlState === '40001' || sqlState === '40P01')) return 'serialization_conflict';
  // Prisma's PostgreSQL connector can wrap a deadlock raised INSIDE a trigger
  // as UnknownRequestError (no meta/code). Match only its SQLSTATE marker,
  // never a generic application error or a validation error containing input.
  if (error instanceof Prisma.PrismaClientUnknownRequestError &&
      /PostgresError \{ code: "(?:40001|40P01)"/.test(error.message)) return 'serialization_conflict';
  if (code === 'P2028') return 'tx_timeout';
  // P2024: "This request could not be processed because the connection pool
  // is exhausted" -- nunca se reintenta dentro del mismo request: presionar
  // mas un pool ya agotado empeora las cosas, no las arregla.
  if (code === 'P2024') return 'pool_timeout';
  return 'unknown';
}

function retryBackoffMs(attempt: number): number {
  return Math.random() * Math.min(RETRY_BACKOFF_CAP_MS, RETRY_BACKOFF_BASE_MS * 2 ** attempt);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

type StoredHeaders = Record<string, string>;

export function classifyIdempotencyRecord(
  existing: { requestHash: string; status: IdempotencyStatus },
  incomingHash: string,
): 'COLLISION' | 'IN_FLIGHT' | 'REPLAY' {
  if (existing.requestHash !== incomingHash) return 'COLLISION';
  if (existing.status === IdempotencyStatus.IN_FLIGHT) return 'IN_FLIGHT';
  return 'REPLAY';
}

export type CommandContext = {
  commandId: string;
  requestId: string;
  correlationId: string;
  meta: ReturnType<typeof createRequestMeta>;
};

export type IdempotentCommandInput = {
  request: Request;
  routeId: string;
  principalKind: PrincipalKind;
  principalId: string;
  body: unknown;
  execute: (tx: Prisma.TransactionClient, context: CommandContext) => Promise<StoredHttpOutcome>;
  /** Ver el comentario de `RetryPolicy` mas arriba. Omitido = politica por defecto. */
  retryPolicy?: RetryPolicy;
  /** Solo permite devolver un outcome ya completado; no reclama ni ejecuta el comando. */
  replayOnly?: boolean;
};

export async function cleanupExpiredIdempotencyRecords(batchSize = 500): Promise<number> {
  const expired = await prisma.idempotencyRecord.findMany({
    where: { expiresAt: { lte: new Date() } },
    orderBy: { expiresAt: 'asc' },
    take: batchSize,
    select: { id: true },
  });
  if (!expired.length) return 0;
  const deleted = await prisma.idempotencyRecord.deleteMany({
    where: { id: { in: expired.map(({ id }) => id) } },
  });
  return deleted.count;
}

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  return `{${Object.keys(value as Record<string, unknown>)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${canonicalJson((value as Record<string, unknown>)[key])}`)
    .join(',')}}`;
}

function requestHash(request: Request, body: unknown): string {
  const url = new URL(request.url);
  const canonical = `${request.method.toUpperCase()}\n${url.pathname}${url.search}\n${canonicalJson(body)}`;
  return createHash('sha256').update(canonical, 'utf8').digest('hex');
}

function persistedOutcome(record: {
  responseStatus: number | null;
  responseMediaType: string | null;
  responseHeaders: Prisma.JsonValue | null;
  responseBody: Uint8Array<ArrayBufferLike> | null;
}): StoredHttpOutcome {
  if (record.responseStatus === null || record.responseBody === null) {
    throw new Error('Outcome idempotente COMPLETED incompleto');
  }
  return {
    status: record.responseStatus,
    mediaType: record.responseMediaType,
    headers: (record.responseHeaders ?? {}) as StoredHeaders,
    body: new Uint8Array(record.responseBody),
  };
}

function idempotencyError(error: ApiError) {
  return responseFromOutcome(errorOutcome(error, createRequestMeta()));
}

export async function withIdempotency(input: IdempotentCommandInput) {
  const key = input.request.headers.get('idempotency-key')?.trim();
  if (!key) {
    return idempotencyError(
      new ApiError(400, 'IDEMPOTENCY_KEY_REQUIRED', 'Idempotency-Key es obligatorio'),
    );
  }
  if (!UUID_PATTERN.test(key)) {
    return idempotencyError(
      new ApiError(400, 'INVALID_IDEMPOTENCY_KEY', 'Idempotency-Key debe ser un UUID'),
    );
  }

  const hash = requestHash(input.request, input.body);
  const requestId = input.request.headers.get('x-request-id')?.trim() || randomUUID();
  const correlationId = randomUUID();
  const expiresAt = new Date(Date.now() + RETENTION_MS);
  const leaseExpiresAt = new Date(Date.now() + CLAIM_LEASE_MS);

  // Retention is enforced opportunistically at the command boundary. A
  // dedicated worker can call the exported cleanup function with larger
  // batches, but an expired key is never allowed to shadow a new command.
  await prisma.idempotencyRecord.deleteMany({
    where: {
      principalKind: input.principalKind,
      principalId: input.principalId,
      routeId: input.routeId,
      key,
      expiresAt: { lte: new Date() },
    },
  });

  let claimed;
  try {
    claimed = await prisma.idempotencyRecord.create({
      data: {
        principalKind: input.principalKind,
        principalId: input.principalId,
        routeId: input.routeId,
        key,
        requestId,
        requestHash: hash,
        correlationId,
        leaseExpiresAt,
        expiresAt,
      },
    });
  } catch (error) {
    if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2002') throw error;
    const existing = await prisma.idempotencyRecord.findUnique({
      where: {
        principalKind_principalId_routeId_key: {
          principalKind: input.principalKind,
          principalId: input.principalId,
          routeId: input.routeId,
          key,
        },
      },
    });
    if (!existing) throw error;
    const classification = classifyIdempotencyRecord(existing, hash);
    if (classification === 'COLLISION') {
      return idempotencyError(
        new ApiError(409, 'IDEMPOTENCY_KEY_REUSED', 'La clave ya fue usada con otro request'),
      );
    }
    if (input.replayOnly && classification !== 'REPLAY') {
      return idempotencyError(new ApiError(409, 'IDEMPOTENCY_REPLAY_UNAVAILABLE', 'No existe una respuesta confirmada para este reintento'));
    }
    if (classification === 'IN_FLIGHT') {
      if (existing.leaseExpiresAt > new Date()) {
        const retrySeconds = Math.max(1, Math.ceil((existing.leaseExpiresAt.getTime() - Date.now()) / 1000));
        return idempotencyError(
          new ApiError(
            409,
            'IDEMPOTENCY_IN_FLIGHT',
            'El comando con esta clave sigue en ejecucion',
            undefined,
            { 'retry-after': String(retrySeconds) },
          ),
        );
      }
      const reclaimed = await prisma.idempotencyRecord.updateMany({
        where: {
          id: existing.id,
          status: IdempotencyStatus.IN_FLIGHT,
          requestHash: hash,
          leaseExpiresAt: { lte: new Date() },
        },
        data: {
          leaseExpiresAt,
          expiresAt,
          attempts: { increment: 1 },
          correlationId,
        },
      });
      if (!reclaimed.count) {
        return idempotencyError(
          new ApiError(409, 'IDEMPOTENCY_IN_FLIGHT', 'El comando fue reclamado por otro request', undefined, { 'retry-after': '1' }),
        );
      }
      claimed = await prisma.idempotencyRecord.findUniqueOrThrow({ where: { id: existing.id } });
    } else {
      return responseFromOutcome(persistedOutcome(existing));
    }
  }

  if (input.replayOnly) {
    await prisma.idempotencyRecord.delete({ where: { id: claimed.id } }).catch(() => {});
    return idempotencyError(new ApiError(409, 'IDEMPOTENCY_REPLAY_UNAVAILABLE', 'No existe una respuesta confirmada para este reintento'));
  }

  const context: CommandContext = {
    commandId: claimed.id,
    requestId: claimed.requestId,
    correlationId: claimed.correlationId,
    meta: createRequestMeta(claimed.requestId),
  };

  const policy = resolveRetryPolicy(input.retryPolicy);

  const runTransaction = () => prisma.$transaction(
    async (tx) => {
      // Snapshot the actor before the domain command. Commands such as user or
      // credential deletion can remove the principal row they must still audit.
      const actor = input.principalKind === PrincipalKind.USER
        ? await tx.usuario.findUnique({ where: { id: input.principalId }, select: { tenantId: true, nombre: true, email: true, rol: true } })
        : input.principalKind === PrincipalKind.DESKTOP_CREDENTIAL
          ? await tx.credencialDocente.findUnique({ where: { id: input.principalId }, select: { tenantId: true, username: true } })
          : null;
      let result: StoredHttpOutcome;
      try {
        result = await input.execute(tx, context);
      } catch (error) {
        if (!(error instanceof ApiError)) throw error;
        result = errorOutcome(error, context.meta);
      }

      if (result.status >= 200 && result.status < 300 && input.principalKind !== PrincipalKind.ANONYMOUS) {
        if (actor?.tenantId) {
          const actorName = 'email' in actor ? `${actor.nombre} <${actor.email}>` : actor.username;
          const actorType = 'rol' in actor ? actor.rol : 'DESKTOP_CREDENTIAL';
          await tx.auditLog.create({
            data: {
              tenantId: actor.tenantId,
              accion: input.routeId,
              entidad: input.routeId.split('.')[0] || 'command',
              usuarioId: input.principalId,
              usuarioNombre: actorName,
              usuarioTipo: actorType,
              descripcion: `Comando ${input.routeId} confirmado`,
              metadata: {
                commandId: context.commandId,
                requestId: context.requestId,
                correlationId: context.correlationId,
              },
            },
          });
        }
      }

      await tx.idempotencyRecord.update({
        where: { id: claimed.id },
        data: {
          status: IdempotencyStatus.COMPLETED,
          responseStatus: result.status,
          responseMediaType: result.mediaType,
          responseHeaders: result.headers,
          responseBody: Buffer.from(result.body),
        },
      });
      return result;
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: policy.txTimeoutMs },
  );

  let outcome: StoredHttpOutcome | undefined;
  const retryStartedAt = Date.now();
  let lastAttemptDurationMs = 0;
  for (let attempt = 0; attempt < policy.maxAttempts; attempt += 1) {
    if (attempt > 0) {
      // Revisa el presupuesto *antes* de lanzar el intento, no solo despues
      // de que falle: si el ultimo intento ya costo tanto como lo que queda
      // de presupuesto, lanzar otro igual de caro no va a alcanzar a
      // terminar dentro de la ventana. Mejor no empezarlo.
      const elapsed = Date.now() - retryStartedAt;
      if (elapsed + lastAttemptDurationMs > policy.wallClockBudgetMs) break;
    }
    const attemptStartedAt = Date.now();
    try {
      outcome = await runTransaction();
      break;
    } catch (error) {
      lastAttemptDurationMs = Date.now() - attemptStartedAt;
      const classification = classifyPrismaError(error);
      const retryable = classification === 'serialization_conflict'
        || (classification === 'tx_timeout' && policy.retryOnTxTimeout);
      if (!retryable) {
        // P2024 (pool agotado) y un P2028 que la ruta marco como "no es
        // contencion, es trabajo lento" (retryOnTxTimeout: false) son
        // errores reconocidos pero deliberadamente no se reintentan dentro
        // del mismo request: caen directo al 503 limpio de abajo. Cualquier
        // otro error sigue siendo crudo, sin cambios de comportamiento.
        if (classification === 'unknown') throw error;
        break;
      }
      if (attempt === policy.maxAttempts - 1) break;
      await sleep(retryBackoffMs(attempt));
    }
  }
  if (!outcome) {
    // Los reintentos se agotaron, o el error reconocido (P2024, o P2028 sin
    // reintento) nunca se reintento. La transaccion nunca confirmo nada, asi
    // que la clave no queda bloqueando un reintento inmediato: se libera el
    // claim en vez de dejarlo IN_FLIGHT por el resto del lease.
    await prisma.idempotencyRecord.delete({ where: { id: claimed.id } }).catch(() => {});
    outcome = errorOutcome(
      new ApiError(
        503,
        'WRITE_CONFLICT',
        'El servidor esta bajo alta contencion de escritura, reintenta en un momento',
        undefined,
        { 'retry-after': '1' },
      ),
      context.meta,
    );
  }

  return responseFromOutcome(outcome);
}

export { PrincipalKind };
