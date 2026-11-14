import { NextRequest } from 'next/server';
import { RevocationReason } from '@prisma/client';
import { desktopCredentialView } from '@/lib/auth/desktop-credential';
import { prisma } from '@/lib/prisma';
import { withIdempotency } from '@/lib/api/idempotency';
import { ApiError, jsonError, successOutcome, toApiError } from '@/lib/api/rest';
import { principalName } from '@/lib/api/ticket-command';
import { enforceAuthRateLimit } from '@/lib/auth/rate-limit';
import { registerSessionResponseBestEffort } from '@/lib/auth/user-sessions';
import {
  assertTenantAccessible,
  authenticateRequest,
  issueAccessSession,
  principalKind,
  RENEW_REPLAY_WINDOW_MS,
} from '@/lib/auth/session';

// Tope generoso: el peor caso legitimo del escritorio (los
// RENEW_RETRY_MAX_ATTEMPTS=5 reintentos acotados del arranque, mas el timer
// normal de 60s reintentando sin red durante toda la ventana de 15 min) no
// pasa de ~20 llamadas. El movil (USER) renueva mucho menos seguido — solo
// al volver a primer plano (`_resume`) — asi que nunca se acerca a este
// tope en uso normal, ni siquiera con varios dispositivos de la misma
// cuenta: la clave de `enforceAuthRateLimit` combina IP + principal.id, asi
// que dos dispositivos en redes distintas (el caso tipico: celular en datos
// moviles, otro equipo en otra red) tienen cupos independientes. Solo
// comparten cupo si ademas coinciden en la IP observada por el servidor
// (mismo NAT/Wifi); aun ahi, el worst case es un retraso de reintento de
// hasta 15 min (un 429 nunca desloguea, ver renewSession() en el movil y
// renewSessionOnce() en el escritorio), irrelevante frente a la ventana de
// gracia de dias. Esto solo cierra el abuso (inflar SessionRevocation/
// AuditLog sin limite); el uso normal nunca lo toca.
const RENEW_RATE_LIMIT = 20;

export async function POST(request: NextRequest) {
  try {
    // authenticateRequest already re-validates tenant status/epoch as of the
    // request, but re-checks here too: nothing must be able to mint a fresh,
    // longer-lived token from data staler than "right now". Solo este
    // endpoint habilita la ventana de gracia de renovacion (30 dias para
    // CREDENCIAL DE SALA, 14 para USER — DESKTOP_RENEW_GRACE_SECONDS /
    // USER_RENEW_GRACE_SECONDS en session.ts): el resto de las rutas sigue
    // rechazando un token vencido sin excepción.
    const principal = await authenticateRequest(request, { bearerOnly: true, allowDesktopRenewGrace: true, allowRenewReplay: true });
    const priorRenewal = await prisma.sessionRevocation.findUnique({
      where: { sessionId: principal.sessionId },
      select: { reason: true, principalKind: true, principalId: true, authEpoch: true, createdAt: true },
    });
    const replayOnly = priorRenewal?.reason === RevocationReason.RENEW
      && priorRenewal.principalId === principal.id
      && priorRenewal.principalKind === principalKind(principal)
      && priorRenewal.authEpoch === principal.authEpoch
      && Date.now() - priorRenewal.createdAt.getTime() <= RENEW_REPLAY_WINDOW_MS;
    // Punto 5 del alcance: que no se pueda inflar SessionRevocation/AuditLog
    // de forma abusiva renovando en loop. Por principal, no por sessionId
    // (cada renovación emite un sessionId nuevo, así que contar por
    // sessionId nunca acumularía nada).
    await enforceAuthRateLimit(request, 'auth.renew', principal.id, RENEW_RATE_LIMIT);
    // Si authenticateRequest aceptó un token ya vencido (dentro de la
    // ventana de gracia que corresponda a este principal), queda registrado
    // para auditoría/monitoreo sin guardar el token en sí.
    const renewedFromExpiredToken = principal.expiresAt.getTime() <= Date.now();
    const tenant = principal.tenantId
      ? await prisma.tenant.findUnique({
          where: { id: principal.tenantId },
          select: { status: true, accessEpoch: true, slug: true },
        })
      : null;
    if (principal.tenantId) {
      assertTenantAccessible({ tokenTenantAccessEpoch: principal.tenantAccessEpoch, tenant });
    }
    let body: Record<string, unknown>;
    try {
      body = await request.json();
    } catch {
      throw new ApiError(400, 'BAD_REQUEST', 'JSON invalido');
    }
    const response = await withIdempotency({
      request,
      routeId: 'auth.renew',
      principalKind: principalKind(principal),
      principalId: principal.id,
      body,
      replayOnly,
      execute: async (tx, context) => {
        if (Object.keys(body).length > 0) {
          throw new ApiError(400, 'BAD_REQUEST', 'El body de auth.renew debe ser {}');
        }
        const session = await issueAccessSession(
          principal.kind === 'USER'
            ? {
                kind: 'USER',
                id: principal.id,
                tenantId: principal.tenantId,
                tenantAccessEpoch: tenant?.accessEpoch ?? null,
                role: principal.role,
                authEpoch: principal.authEpoch,
                email: principal.email,
              }
            : {
                kind: 'DESKTOP_CREDENTIAL',
                id: principal.id,
                tenantId: principal.tenantId,
                tenantAccessEpoch: tenant!.accessEpoch,
                role: 'DESKTOP_CREDENTIAL',
                authEpoch: principal.authEpoch,
                username: principal.username,
              },
        );
        // SessionRevocation.sessionId es @unique: dos renovaciones
        // concurrentes del MISMO token (mismo sessionId original) chocan
        // aca, una gana y la otra no. `createMany` + `skipDuplicates` usa
        // ON CONFLICT DO NOTHING en vez de dejar que Postgres lance la
        // violacion de unicidad: un `create` normal aborta la transaccion
        // completa al chocar (25P02 en cualquier statement posterior, como
        // el `idempotencyRecord.update` de withIdempotency), y relanzar un
        // ApiError desde un catch NO deshace eso. Con `skipDuplicates`,
        // perder la carrera es un `count: 0` comun, sin ningun error SQL de
        // por medio, asi que el ApiError de abajo es un throw JS limpio que
        // withIdempotency puede convertir en un 409 normal (ver revisión
        // f0fb312, hallazgo 1): el llamador perdedor ya sabe tratar un 409
        // como transitorio (su single-flight `renewSessionOnce` lo clasifica
        // igual que un 5xx), nunca como el 401 que lo desloguearia.
        const revocation = await tx.sessionRevocation.createMany({
          data: [{
            sessionId: principal.sessionId,
            principalKind: principalKind(principal),
            principalId: principal.id,
            tenantId: principal.tenantId,
            authEpoch: principal.authEpoch,
            reason: RevocationReason.RENEW,
          }],
          skipDuplicates: true,
        });
        if (revocation.count === 0) {
          throw new ApiError(409, 'RENEW_CONFLICT', 'Esta sesión ya fue renovada por otra solicitud, reintenta');
        }
        // Registro explícito (sin el token) de cada renovación hecha con un
        // token ya vencido: solo puede pasar dentro de la ventana de gracia
        // que corresponda a este principal, y es la señal a vigilar si se
        // quiere detectar uso de una sesión robada mucho después de su
        // vencimiento. Cubre tanto CREDENCIAL DE SALA como USER (admin y
        // soporte, p.ej. desde el celular) con tenant real.
        //
        // SUPERADMIN (el unico USER con tenantId null) es un caso aparte:
        // AuditLog.tenantId no es nullable, y 'tenant_default' NO es una fila
        // neutra de compatibilidad — es el tenant real de INACAP (sembrado
        // por la migracion de fundacion multi-tenant). Escribir ahi la
        // renovacion de un SUPERADMIN filtraria su email y su actividad al
        // GET /api/auditoria de cualquier ADMIN de ese tenant (hallazgo de
        // seguridad en la revision de fbe6d29). PlatformAuditLog tampoco
        // sirve: su tenantId tampoco es nullable, mismo problema. Hasta que
        // exista una tabla de auditoria de plataforma sin esa restriccion
        // (fuera de este alcance: requiere migracion), un SUPERADMIN que
        // renueva con gracia solo queda en un log de servidor estructurado,
        // nunca en una tabla visible por tenant.
        if (renewedFromExpiredToken) {
          if (principal.tenantId) {
            const name = principalName(principal);
            await tx.auditLog.create({
              data: {
                tenantId: principal.tenantId,
                accion: 'AUTH_RENEW_EXPIRED_GRACE',
                entidad: principal.kind === 'USER' ? 'Usuario' : 'CredencialDocente',
                entidadId: principal.id,
                usuarioId: principal.id,
                usuarioNombre: name,
                usuarioTipo: principal.kind === 'USER' ? principal.role : 'DESKTOP_CREDENTIAL',
                descripcion: `${principal.kind === 'USER' ? 'Usuario' : 'Credencial'} ${name} renovó sesión con token vencido dentro de la ventana de gracia`,
                metadata: {
                  sessionId: principal.sessionId,
                  tokenExpiredAt: principal.expiresAt.toISOString(),
                },
              },
            });
          } else {
            console.warn('[auth/renew] AUTH_RENEW_EXPIRED_GRACE (SUPERADMIN, sin tabla de auditoria por tenant)', {
              principalId: principal.id,
              usuarioTipo: principal.role,
              sessionId: principal.sessionId,
              tokenExpiredAt: principal.expiresAt.toISOString(),
            });
          }
        }
        const outcome = principal.kind === 'DESKTOP_CREDENTIAL'
          ? {
              session,
              credential: await desktopCredentialView(
                tx,
                principal.tenantId,
                principal.id,
              ),
              tenantSlug: tenant?.slug,
            }
          : { session };
        return successOutcome(outcome, context.meta);
      },
    });
    if (principal.kind === 'USER') {
      await registerSessionResponseBestEffort({
        response,
        principalId: principal.id,
        tenantId: principal.tenantId,
        userAgent: request.headers.get('user-agent'),
        replacedSessionId: principal.sessionId,
      });
    }
    return response;
  } catch (error) {
    return jsonError(toApiError(error));
  }
}
