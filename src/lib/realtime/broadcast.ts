import type { RealtimeClient } from "./types";

/**
 * Cliente de BroadcastChannel para sincronización entre pestañas
 * Se usa como fallback cuando Firebase no está disponible
 */
export function createBroadcastClient(): RealtimeClient {
  const channels = new Map<string, BroadcastChannel>();
  const subscriptions = new Map<string, Set<(data: any) => void>>();

  function getOrCreateChannel(channelName: string): BroadcastChannel {
    if (!channels.has(channelName)) {
      const bc = new BroadcastChannel(channelName);
      channels.set(channelName, bc);

      // Configurar listener para este canal
      bc.onmessage = (event) => {
        const callbacks = subscriptions.get(channelName);
        if (callbacks) {
          callbacks.forEach((cb) => {
            try {
              cb(event.data);
            } catch (e) {
              console.error(`Error en callback de ${channelName}:`, e);
            }
          });
        }
      };
    }
    return channels.get(channelName)!;
  }

  return {
    subscribe(channelName: string, callback: (data: any) => void): () => void {
      // Asegurar que el canal existe
      getOrCreateChannel(channelName);

      // Agregar callback
      if (!subscriptions.has(channelName)) {
        subscriptions.set(channelName, new Set());
      }
      subscriptions.get(channelName)!.add(callback);

      // Retornar función de desuscripción
      return () => {
        const callbacks = subscriptions.get(channelName);
        if (callbacks) {
          callbacks.delete(callback);
          if (callbacks.size === 0) {
            subscriptions.delete(channelName);
            // Cerrar canal si no hay más suscriptores
            const bc = channels.get(channelName);
            if (bc) {
              bc.close();
              channels.delete(channelName);
            }
          }
        }
      };
    },

    publish(channelName: string, data: any): void {
      const bc = getOrCreateChannel(channelName);
      bc.postMessage(data);
    },

    disconnect(): void {
      // Cerrar todos los canales
      channels.forEach((bc) => bc.close());
      channels.clear();
      subscriptions.clear();
    },
  };
}
