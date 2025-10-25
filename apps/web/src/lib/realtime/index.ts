/**
 * Factory para crear el cliente de tiempo real
 * Decide entre Firebase o BroadcastChannel según configuración
 */

import type { RealtimeClient, FirebaseProvider } from "./types";
import { createBroadcastClient } from "./broadcast";
import { createFirebaseProvider } from "./providers/firebase";

let clientInstance: RealtimeClient | FirebaseProvider | null = null;

/**
 * Obtiene el cliente de tiempo real (singleton)
 * Por defecto usa Firebase, fallback a BroadcastChannel
 */
export function getRealtimeClient(): RealtimeClient | FirebaseProvider {
  if (clientInstance) {
    return clientInstance;
  }

  const provider = process.env.NEXT_PUBLIC_REALTIME_PROVIDER || "broadcast";

  try {
    if (provider === "firebase") {
      console.log("🔥 Inicializando Firebase para tiempo real");
      clientInstance = createFirebaseProvider();
    } else {
      console.log("📡 Usando BroadcastChannel para sincronización entre pestañas");
      clientInstance = createBroadcastClient();
    }
  } catch (error) {
    console.error("Error al inicializar proveedor de tiempo real:", error);
    console.log("↩️  Fallback a BroadcastChannel");
    clientInstance = createBroadcastClient();
  }

  return clientInstance;
}

/**
 * Determina si el cliente actual es Firebase
 */
export function isFirebaseProvider(
  client: RealtimeClient | FirebaseProvider
): client is FirebaseProvider {
  return "onEquiposByLab" in client;
}

/**
 * Reinicia el cliente (útil para testing o cambio de configuración)
 */
export function resetRealtimeClient(): void {
  if (clientInstance) {
    clientInstance.disconnect();
    clientInstance = null;
  }
}

// Re-exportar tipos y utilidades
export * from "./types";
export * from "./utils";
