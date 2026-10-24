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
const RETRY_ATTEMPTS = 12;
const RETRY_BACKOFF_BASE_MS = 25;
const RETRY_BACKOFF_CAP_MS = 800;
const RETRYABLE_PRISMA_CODES = new Set(['P2034', 'P2028']);
// Cada ciclo P2028 cuesta por si solo hasta el timeout completo de la
// transaccion (5000ms, ver mas abajo): el conteo de intentos por si solo no
// basta para acotar la latencia si varios ciclos caros se encadenan. Se
// observo en la corrida real (100 credenciales): sin este tope, algunas
// respuestas 409/201 tardaron hasta 28s porque el request siguio reintentando
// a traves de varios timeouts de 5s seguidos. Un tope de reloj de pared, no
// de intentos, deja que los conflictos baratos (P2034, milisegundos) se
// reintenten muchas veces, pero corta despues de absorber como mucho un
// timeout caro de mas.
const RETRY_WALL_CLOCK_BUDGET_MS = 6_000;

function isRetryableTransactionError(error: unknown): boolean {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === 'string' && RETRYABLE_PRISMA_CODES.has(code);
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

  const context: CommandContext = {
    commandId: claimed.id,
    requestId: claimed.requestId,
    correlationId: claimed.correlationId,
    meta: createRequestMeta(claimed.requestId),
  };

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
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
  );

  let outcome: StoredHttpOutcome | undefined;
  const retryStartedAt = Date.now();
  for (let attempt = 0; attempt < RETRY_ATTEMPTS; attempt += 1) {
    try {
      outcome = await runTransaction();
      break;
    } catch (error) {
      if (!isRetryableTransactionError(error)) throw error;
      if (attempt === RETRY_ATTEMPTS - 1) break;
      if (Date.now() - retryStartedAt >= RETRY_WALL_CLOCK_BUDGET_MS) break;
      await sleep(retryBackoffMs(attempt));
    }
  }
  if (!outcome) {
    // Los reintentos se agotaron bajo contencion real (deadlock/serializacion
    // sostenidos). La transaccion nunca confirmo nada, asi que la clave no
    // queda bloqueando un reintento inmediato: se libera el claim en vez de
    // dejarlo IN_FLIGHT por el resto del lease.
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
