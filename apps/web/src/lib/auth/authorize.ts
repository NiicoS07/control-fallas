import { EstadoTicket, RolUsuario } from '@prisma/client';
import { resolveTenant, TenantResolutionError } from '@control-fallas/realtime-server';
import { ApiError } from '@/lib/api/rest';
import type { AuthenticatedPrincipal } from './session';

/**
 * Single call site for the shared `resolveTenant()` (also used by the WebSocket
 * layer) so REST route guards and `authorize()` never re-derive tenant
 * membership independently. Missing tenant is a REST-layer 403, not the
 * generic TenantResolutionError the shared helper throws.
 */
export function requireTenant(principal: AuthenticatedPrincipal): string {
  try {
    return resolveTenant(principal);
  } catch (error) {
    if (error instanceof TenantResolutionError) {
      throw new ApiError(403, 'FORBIDDEN', 'Operacion no autorizada');
    }
    throw error;
  }
}

export type AuthorizationResource = {
  tenantId: string;
  mantencionProgramada?: boolean;
  asignaciones?: { usuarioId: string }[];
  reportadoPor?: string | null;
  asignadoA?: string | null;
  laboratorioId?: number | null;
  credencialDocenteId?: string | null;
  credentialIds?: string[];
  /** Autor de un registro de mantención (`RegistroMantencion.autorId`). */
  autorId?: string | null;
  /** Solo la necesita `TICKET_VIEW`, para distinguir un PENDIENTE sin asignar. */
  estado?: EstadoTicket;
};

export type AuthorizationAction =
  | 'ADMIN'
  | 'SUPPORT_OR_ADMIN'
  | 'TICKET_CREATE'
  | 'TICKET_ASSIGN'
  | 'TICKET_RELEASE'
  | 'TICKET_REPAIR'
  | 'TICKET_CLOSE'
  | 'TICKET_CANCEL'
  | 'TICKET_EDIT'
  | 'TICKET_REOPEN'
  | 'TICKET_COMMENT'
  | 'TICKET_VIEW'
  | 'SOLICITUD_EXECUTE'
  | 'SOLICITUD_REOPEN'
  | 'EQUIPMENT_READ'
  | 'SPACE_READ'
  | 'MAINTENANCE_EDIT'
  | 'REQUIREMENT_READ'
  | 'REQUIREMENT_RESPONSE_EDIT'
  | 'REQUIREMENT_CAMPAIGN_MANAGE';

/**
 * Tenant mismatch is evaluated before role/resource predicates. This ordering
 * is security-significant: cross-tenant resources are indistinguishable from
 * missing resources and therefore always produce 404.
 */
export function authorize(
  principal: AuthenticatedPrincipal,
  action: AuthorizationAction,
  resource: AuthorizationResource,
): void {
  const tenantId = requireTenant(principal);
  if (tenantId !== resource.tenantId) {
    throw new ApiError(404, 'NOT_FOUND', 'Recurso no encontrado');
  }

  const isAdmin = principal.kind === 'USER' && principal.role === RolUsuario.ADMIN;
  const isSupport = principal.kind === 'USER' && principal.role === RolUsuario.SOPORTE_TECNICO;
  const isCredential = principal.kind === 'DESKTOP_CREDENTIAL';

  // Flujo programado: lectura para todo soporte; ejecución para participantes.
  // Admin administra y participa en el chat, pero no marca equipos.
  if (resource.mantencionProgramada) {
    const participante = isSupport && !!resource.asignaciones?.some(a => a.usuarioId === principal.id);
    const allowed = action === 'TICKET_VIEW' ? isAdmin || isSupport
      : action === 'TICKET_COMMENT' ? isAdmin || participante
      : action === 'SOLICITUD_EXECUTE' ? participante
      : action === 'TICKET_ASSIGN' ? isSupport
      : action === 'TICKET_RELEASE' ? participante
      : ['ADMIN', 'TICKET_CLOSE', 'TICKET_CANCEL', 'TICKET_EDIT', 'SUPPORT_OR_ADMIN'].includes(action) ? isAdmin
      : false;
    if (!allowed) throw new ApiError(403, 'FORBIDDEN', 'Operacion no autorizada');
    return;
  }

  let allowed = false;
  switch (action) {
    case 'ADMIN':
      allowed = isAdmin;
      break;
    case 'SUPPORT_OR_ADMIN':
      allowed = isAdmin || isSupport;
      break;
    case 'TICKET_CREATE':
      allowed = isCredential;
      break;
    case 'EQUIPMENT_READ':
      allowed = isAdmin || isSupport || (isCredential && principal.laboratorioId != null && resource.laboratorioId === principal.laboratorioId);
      break;
    case 'SPACE_READ':
      allowed = isAdmin || isSupport || (isCredential && principal.laboratorioId != null && resource.laboratorioId === principal.laboratorioId);
      break;
    case 'TICKET_ASSIGN':
      allowed = isAdmin || isSupport;
      break;
    case 'TICKET_RELEASE':
    case 'TICKET_REPAIR':
    case 'TICKET_CLOSE':
      allowed = isAdmin || (isSupport && resource.asignadoA === principal.id);
      break;
    case 'TICKET_CANCEL':
    case 'TICKET_EDIT':
      allowed = isAdmin || (isCredential && resource.reportadoPor === principal.id && !resource.asignadoA);
      break;
    // Un registro de mantención lo edita y lo borra su autor o un admin.
    // Una credencial docente nunca anota mantenciones, así que queda fuera.
    case 'MAINTENANCE_EDIT':
      allowed = isAdmin || (isSupport && resource.autorId === principal.id);
      break;
    case 'TICKET_REOPEN':
      allowed =
        isAdmin ||
        (isSupport && resource.asignadoA === principal.id) ||
        (isCredential && resource.reportadoPor === principal.id);
      break;
    // Ejecutar una solicitud (marcar el resultado de cada equipo, abrir la
    // falla enlazada de uno que quedó CON_FALLA) es la única acción de ticket
    // que el admin NO tiene: lo hace quien está en la sala con el equipo
    // delante, o sea el soporte asignado, y nadie más. Por eso no reutiliza
    // TICKET_REPAIR, que sí deja entrar al admin. El docente que la pidió
    // tampoco ejecuta: pide y mira el avance.
    case 'SOLICITUD_EXECUTE':
      allowed = isSupport && resource.asignadoA === principal.id;
      break;
    // Reabrir una solicitud devuelve a PENDIENTE el resultado de cada equipo
    // seleccionado, así que no lo hace quien la pidió: solo el admin o el
    // soporte asignado. En una falla, reabrir sí lo puede pedir la credencial
    // que la reportó ("el problema persiste"), y eso no cambia: esa es
    // TICKET_REOPEN.
    case 'SOLICITUD_REOPEN':
      allowed = isAdmin || (isSupport && resource.asignadoA === principal.id);
      break;
    // La conversacion es solo entre el soporte asignado y quien reporto
    // (docente/sala). Un admin y cualquier otro usuario que no es parte del
    // ticket lo ven en modo lectura, igual en web, escritorio y movil.
    case 'TICKET_COMMENT':
      allowed =
        (isSupport && resource.asignadoA === principal.id) ||
        (isCredential && resource.reportadoPor === principal.id);
      break;
    // La misma tarjeta "abrible" que calcula el tablero (RF041): admin
    // siempre, soporte sobre lo suyo, sobre un PENDIENTE sin asignar (que
    // puede tomar con `asignar` aunque todavia no lo haga) o sobre cualquier
    // CERRADO/CANCELADO del tenant (decision del usuario tras probar el
    // tablero, tablero-modal-ticket: son historial, no trabajo de otro
    // soporte en curso), la credencial sobre lo que reporto. Deliberadamente
    // mas amplia que TICKET_COMMENT: ver el ticket no habilita a comentarlo
    // (y un CERRADO/CANCELADO tampoco admite comentarios de nadie, eso no
    // cambia).
    case 'TICKET_VIEW':
      allowed =
        isAdmin ||
        (isSupport && resource.asignadoA === principal.id) ||
        (isSupport && !resource.asignadoA && resource.estado === EstadoTicket.PENDIENTE) ||
        (isSupport &&
          (resource.estado === EstadoTicket.CERRADO || resource.estado === EstadoTicket.CANCELADO)) ||
        (isCredential && resource.reportadoPor === principal.id);
      break;
    // Requerimientos semestrales: el módulo entero es de admin y soporte. Una
    // credencial de sala (el docente) NO tiene acceso a nada de esto, ni de
    // lectura — es la decisión de la propuesta, y por eso son acciones propias
    // y no `SUPPORT_OR_ADMIN`/`ADMIN` reutilizadas: la tabla de permisos del
    // módulo queda escrita acá y el 403 del docente se contrata en los tests.
    //
    // Leer y cargar están separadas aunque hoy coincidan en quién las pasa: la
    // propuesta ya distingue "cargar respuestas" (soporte) de "crear, abrir y
    // cerrar" (admin), y una lectura para alguien más (un jefe de carrera, por
    // ejemplo) se agrega acá sin tocar la escritura.
    case 'REQUIREMENT_READ':
    case 'REQUIREMENT_RESPONSE_EDIT':
      allowed = isAdmin || isSupport;
      break;
    // Crear la campaña, corregirla mientras es borrador, abrirla y cerrarla:
    // solo el admin. Soporte carga respuestas, no maneja el calendario.
    case 'REQUIREMENT_CAMPAIGN_MANAGE':
      allowed = isAdmin;
      break;
  }

  if (!allowed) throw new ApiError(403, 'FORBIDDEN', 'Operacion no autorizada');
}

/**
 * Variante que no lanza: la usa el tablero para marcar cada tarjeta con la
 * misma regla que decide si el detalle responde 200, sin interrumpir la
 * respuesta completa por un 403 de una sola tarjeta.
 */
export function isAuthorized(
  principal: AuthenticatedPrincipal,
  action: AuthorizationAction,
  resource: AuthorizationResource,
): boolean {
  try {
    authorize(principal, action, resource);
    return true;
  } catch {
    return false;
  }
}
