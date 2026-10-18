import { getRealtimeClient } from './index';
import type { RealtimeClient } from './types';

/**
 * Publica que un ticket cambió, para que otras pestañas del mismo navegador
 * se actualicen en modo `broadcast` (desarrollo sin worker): mismo patrón
 * que ya usan `labs` y `equipos-updated` (el cliente que hizo la mutación
 * publica después de una respuesta 2xx, nunca si falló). Con el provider
 * `socket`, `publish()` es un no-op (ver `providers/socket.ts`): el outbox
 * del servidor ya emite el evento real a todas las pestañas y navegadores.
 * Entre navegadores distintos, en modo `broadcast`, sigue haciendo falta el
 * worker: `BroadcastChannel` no cruza procesos ni equipos.
 *
 * `changeKinds` replica el vocabulario que ya emiten las rutas de
 * `api/tickets/*` (`commented`, `updated`, `assigned`, `closed`, …) para que
 * `tipoRefetchParaEvento` decida el mismo refetch sin importar el transporte.
 */
export function publicarTicketMutado(
  exito: boolean,
  ticketId: number,
  changeKinds: string[],
  client: Pick<RealtimeClient, 'publish'> = getRealtimeClient(),
): boolean {
  if (!exito) return false;
  try {
    client.publish('tickets-updated', { ticketId, changeKinds, timestamp: Date.now() });
    return true;
  } catch (e) {
    console.warn('No se pudo publicar el evento de ticket:', e);
    return false;
  }
}
