/**
 * Hook para sincronización en tiempo real con Firebase
 */

'use client';

import { useEffect, useRef } from 'react';
import { getRealtimeClient } from '@/lib/realtime/client';

/**
 * Hook para escuchar eventos de tiempo real
 * @param channel - Canal de eventos (ej: 'equipos-updated')
 * @param callback - Función que se ejecuta cuando llega un evento
 */
export function useRealtimeSync(channel: string, callback: (data: any) => void) {
  const callbackRef = useRef(callback);

  // Actualizar ref cuando cambia el callback
  useEffect(() => {
    callbackRef.current = callback;
  }, [callback]);

  useEffect(() => {
    const realtimeClient = getRealtimeClient();
    console.log(`🔌 Web: Conectando a canal ${channel}...`);

    // Suscribirse al canal
    const unsubscribe = realtimeClient.subscribe(channel, (data) => {
      callbackRef.current(data);
    });

    // Cleanup al desmontar
    return () => {
      console.log(`🔌 Web: Desconectando de canal ${channel}...`);
      unsubscribe();
    };
  }, [channel]); // Solo recrear si cambia el canal
}
