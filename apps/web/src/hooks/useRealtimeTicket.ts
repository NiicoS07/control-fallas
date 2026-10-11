/**
 * Suscripción en tiempo real al detalle de un ticket (RF024).
 *
 * Con el provider `socket` se escucha exactamente la queryKey
 * `tenant:{tenantId}:tickets:detail:{id}` que emiten los productores de
 * `api/tickets/*` (`ticketQueryKeys` y la ruta de comentarios), así que un
 * evento de otro ticket o de otro tenant nunca despierta esta página: el
 * filtrado lo hace la queryKey, no la room (las rooms `role:admin` /
 * `role:support` reparten todos los frames del tenant).
 *
 * Con el provider `broadcast` (desarrollo sin worker) no hay queryKeys, así
 * que se mantiene el canal legacy `tickets-updated` igual que el resto de las
 * páginas.
 */

'use client';

import { useEffect, useRef } from 'react';
import { getRealtimeClient, getRealtimeProviderName } from '@/lib/realtime';
import { queryKeys } from '@/lib/realtime/query-keys';
import { useTenantId } from '@/hooks/useRealtimeLabs';

const LEGACY_TICKETS_UPDATED = 'tickets-updated';

/**
 * @param ticketId - Id del ticket abierto, o `null` mientras no se conoce.
 * @param onEvent - Se ejecuta ante cada notificación del canal: eventos de
 *   dominio, `{ resync: true }` del resync/poll REST y `{ dirtyAll: true }`
 *   del fallback a `rest_only`. En todos los casos corresponde volver a pedir
 *   el detalle.
 */
export function useRealtimeTicketDetail(
  ticketId: number | null,
  onEvent: (data: any) => void,
): void {
  const callbackRef = useRef(onEvent);

  useEffect(() => {
    callbackRef.current = onEvent;
  }, [onEvent]);

  const tenantId = useTenantId();

  useEffect(() => {
    if (!ticketId) return;

    const isSocket = getRealtimeProviderName() === 'socket';
    if (isSocket && !tenantId) {
      // Sesión cargando: todavía no hay queryKey válida al que suscribirse.
      return;
    }

    const channel = isSocket
      ? queryKeys.ticketDetail(tenantId as string, ticketId)
      : LEGACY_TICKETS_UPDATED;

    console.log(`🔌 Web: Conectando el ticket #${ticketId} al canal ${channel}...`);

    const unsubscribe = getRealtimeClient().subscribe(channel, (data: any) => {
      // El canal legacy no distingue ticket: si el payload trae uno, se filtra.
      if (!isSocket && data?.ticketId !== undefined && Number(data.ticketId) !== ticketId) return;
      callbackRef.current(data);
    });

    return () => {
      console.log(`🔌 Web: Desconectando el ticket #${ticketId} del canal ${channel}...`);
      unsubscribe();
    };
  }, [ticketId, tenantId]);
}
