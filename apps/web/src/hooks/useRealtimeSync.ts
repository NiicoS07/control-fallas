/**
 * Hook para sincronización en tiempo real con Firebase
 */

'use client';

import { useEffect, useRef } from 'react';
import { useSession } from 'next-auth/react';
import { getRealtimeClient } from '@/lib/realtime/client';
import { getRealtimeProviderName } from '@/lib/realtime';
import { queryKeys } from '@/lib/realtime/query-keys';

/**
 * Mapea los nombres de canal legacy (contrato de `broadcast`/Firebase,
 * ver `apps/web/src/lib/realtime/publisher.ts`) a los `queryKeys` reales
 * que el outbox del provider `socket` efectivamente emite (ver
 * `apps/web/src/lib/api/realtime-events.ts`). El provider `socket` nunca
 * publica `"equipos-updated"` ni `"tickets-updated"`, así que sin esta
 * traducción los callers de `useRealtimeSync` que siguen pidiendo esos
 * canales legacy jamás reciben nada.
 */
function legacyChannelToQueryKeys(channel: string, tenantId: string): string[] {
  switch (channel) {
    case 'equipos-updated':
      // Los callers de este canal no filtran por lab/aula específico, así
      // que se escucha el conjunto amplio: lista de equipos + mapa global
      // (que se invalida en cualquier alta/baja/movimiento de equipo).
      return [queryKeys.equipmentList(tenantId), queryKeys.mapGlobal(tenantId)];
    case 'tickets-updated':
      return [queryKeys.ticketsList(tenantId)];
    default:
      // Canal desconocido: se asume que ya es un queryKey real
      // (`tenant:{tenantId}:...`) y se suscribe tal cual.
      return [channel];
  }
}

/**
 * Hook para escuchar eventos de tiempo real.
 * @param channel - Canal de eventos legacy (ej: 'equipos-updated') o un
 *   queryKey real (`tenant:{tenantId}:...`). Con el provider `socket`, los
 *   nombres legacy se traducen automáticamente a los queryKeys reales que
 *   el servidor emite; con Firebase/broadcast se usa el canal tal cual.
 * @param callback - Función que se ejecuta cuando llega un evento
 */
export function useRealtimeSync(channel: string, callback: (data: any) => void) {
  const callbackRef = useRef(callback);
  const { data: session } = useSession();
  const tenantId = (session?.user as unknown as { tenantId?: string | null } | undefined)?.tenantId ?? null;

  // Actualizar ref cuando cambia el callback
  useEffect(() => {
    callbackRef.current = callback;
  }, [callback]);

  useEffect(() => {
    const realtimeClient = getRealtimeClient();
    const isSocket = getRealtimeProviderName() === 'socket';
    const channels = isSocket && tenantId ? legacyChannelToQueryKeys(channel, tenantId) : [channel];

    if (isSocket && !tenantId) {
      // Sin tenantId todavía (sesión cargando): no hay queryKey válido al
      // que suscribirse, así que se espera al siguiente render.
      return;
    }

    console.log(`🔌 Web: Conectando a canal(es) ${channels.join(', ')}...`);

    const unsubscribers = channels.map((ch) =>
      realtimeClient.subscribe(ch, (data) => {
        callbackRef.current(data);
      })
    );

    // Cleanup al desmontar
    return () => {
      console.log(`🔌 Web: Desconectando de canal(es) ${channels.join(', ')}...`);
      unsubscribers.forEach((unsubscribe) => unsubscribe());
    };
  }, [channel, tenantId]); // Recrear si cambia el canal o el tenant
}
