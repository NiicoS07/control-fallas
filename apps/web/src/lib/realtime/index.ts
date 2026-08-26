/**
 * Factory para crear el cliente de tiempo real
 * Decide entre Firebase o BroadcastChannel según configuración
 */

import type { RealtimeClient, FirebaseProvider } from "./types";
import { createBroadcastClient } from "./broadcast";
import { createFirebaseProvider } from "./providers/firebase";
import { createSocketProvider } from "./providers/socket";

let clientInstance: RealtimeClient | FirebaseProvider | null = null;
let providerName: "socket" | "firebase" | "broadcast" = "broadcast";

/**
 * Obtiene el cliente de tiempo real (singleton)
 * Por defecto usa Firebase, fallback a BroadcastChannel
 */
export function getRealtimeClient(): RealtimeClient | FirebaseProvider {
  if (clientInstance) {
    return clientInstance;
  }

  const provider = process.env.NEXT_PUBLIC_REALTIME_PROVIDER || "broadcast";

  console.log("═══════════════════════════════════════════════════════════");
  console.log("🔧 CONFIGURACIÓN DE TIEMPO REAL");
  console.log("═══════════════════════════════════════════════════════════");
  console.log(`📋 Variable NEXT_PUBLIC_REALTIME_PROVIDER: "${provider}"`);
  console.log(`🌍 Todas las variables NEXT_PUBLIC:`, Object.keys(process.env).filter(k => k.startsWith('NEXT_PUBLIC')));

  try {
    if (provider === "socket") {
      console.log("✅ Modo seleccionado: SOCKET (Socket.IO realtime worker)");
      clientInstance = createSocketProvider();
      providerName = "socket";
      console.log("✅ Cliente Socket.IO inicializado correctamente");
    } else if (provider === "firebase") {
      console.log("✅ Modo seleccionado: FIREBASE (sincronización multi-dispositivo)");
      console.log("🔥 Inicializando cliente Firebase...");
      clientInstance = createFirebaseProvider();
      providerName = "firebase";
      console.log("✅ Cliente Firebase inicializado correctamente");
    } else {
      console.log("✅ Modo seleccionado: BROADCAST (sincronización local entre tabs)");
      console.log("📡 Inicializando cliente BroadcastChannel...");
      clientInstance = createBroadcastClient();
      providerName = "broadcast";
      console.log("✅ Cliente BroadcastChannel inicializado correctamente");
    }
  } catch (error) {
    console.error("❌ Error al inicializar proveedor de tiempo real:", error);
    console.log("↩️  Fallback a BroadcastChannel");
    clientInstance = createBroadcastClient();
    providerName = "broadcast";
  }

  console.log("═══════════════════════════════════════════════════════════");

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
 * Nombre del proveedor de tiempo real actualmente activo (o el que se
 * activaría al llamar `getRealtimeClient()` si aún no se inicializó).
 * Usado para decidir el contrato de canales: el proveedor `socket` emite
 * `queryKeys` reales (`tenant:{tenantId}:...`), mientras que `broadcast`
 * sigue usando los nombres de canal legacy (`"equipos-updated"`, etc.).
 */
export function getRealtimeProviderName(): "socket" | "firebase" | "broadcast" {
  if (!clientInstance) {
    getRealtimeClient();
  }
  return providerName;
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
