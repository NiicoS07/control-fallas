import { initializeApp, getApps, type FirebaseApp } from "firebase/app";
import {
  getFirestore,
  collection,
  query,
  where,
  onSnapshot,
  orderBy,
  limit,
  type Firestore,
  type Unsubscribe,
  connectFirestoreEmulator,
} from "firebase/firestore";
import type { FirebaseProvider, Equipo, LabSummary, AulaSummary } from "../types";
import { summarizeLab, summarizeAula } from "../utils";

let firebaseApp: FirebaseApp | null = null;
let firestoreInstance: Firestore | null = null;

/**
 * Inicializa Firebase con la configuración del entorno
 */
function initFirebase(): { app: FirebaseApp; db: Firestore } {
  if (firebaseApp && firestoreInstance) {
    return { app: firebaseApp, db: firestoreInstance };
  }

  const config = {
    apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
    authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
    projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
    storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
    messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
    appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
  };

  // Verificar que tenemos la configuración mínima
  if (!config.projectId || !config.apiKey) {
    throw new Error(
      "Firebase config incompleta. Verifica las variables NEXT_PUBLIC_FIREBASE_*"
    );
  }

  // Inicializar app si no existe
  if (getApps().length === 0) {
    firebaseApp = initializeApp(config);
  } else {
    firebaseApp = getApps()[0];
  }

  firestoreInstance = getFirestore(firebaseApp);

  // Conectar al emulador si está configurado
  if (
    process.env.NEXT_PUBLIC_FIREBASE_USE_EMULATOR === "true" &&
    typeof window !== "undefined"
  ) {
    try {
      connectFirestoreEmulator(firestoreInstance, "localhost", 8080);
      console.log("✅ Conectado al emulador de Firestore");
    } catch (e) {
      console.warn("⚠️  No se pudo conectar al emulador:", e);
    }
  }

  return { app: firebaseApp, db: firestoreInstance };
}

/**
 * Crea un cliente de Firebase/Firestore para tiempo real
 */
export function createFirebaseProvider(): FirebaseProvider {
  const { db } = initFirebase();
  const activeListeners = new Map<string, Unsubscribe>();

  // Broadcast channels para eventos puntuales (compatibilidad)
  const channels = new Map<string, BroadcastChannel>();

  function getOrCreateChannel(channelName: string): BroadcastChannel {
    if (!channels.has(channelName)) {
      const bc = new BroadcastChannel(channelName);
      channels.set(channelName, bc);
    }
    return channels.get(channelName)!;
  }

  return {
    // Métodos genéricos de RealtimeClient (para compatibilidad con eventos)
    subscribe(channelName: string, callback: (data: any) => void): () => void {
      const listenerId = `${channelName}-${Date.now()}`;

      console.log(`🔥 [Firebase] Suscribiéndose al canal: ${channelName}`);

      // Solo escuchar eventos de los últimos 2 minutos (optimizado para velocidad)
      const twoMinutesAgo = Date.now() - (2 * 60 * 1000);

      // Escuchar la colección 'events' en Firestore filtrada por canal y tiempo
      const q = query(
        collection(db, "events"),
        where("channel", "==", channelName),
        where("timestampMs", ">", twoMinutesAgo),
        orderBy("timestampMs", "desc"),
        limit(10) // Reducido a 10 eventos para mayor velocidad
      );

      console.log(`🔍 Web: Escuchando eventos de ${channelName} (últimos 2 min)`);

      // Conjunto para evitar procesar el mismo evento dos veces
      const processedEventIds = new Set<string>();
      let isFirstSnapshot = true;
      const subscriptionTime = Date.now();

      const unsubscribe = onSnapshot(
        q,
        (snapshot) => {
          snapshot.docChanges().forEach((change) => {
            if (change.type === "added") {
              const eventData = change.doc.data();
              const eventId = change.doc.id;

              // Evitar duplicados
              if (processedEventIds.has(eventId)) {
                return;
              }

              // En el primer snapshot, ignorar eventos anteriores
              if (isFirstSnapshot) {
                const eventTime = eventData.timestampMs || Date.now();
                if (eventTime < subscriptionTime) {
                  processedEventIds.add(eventId);
                  return;
                }
              }

              processedEventIds.add(eventId);
              console.log(`🔥 [Firebase] Evento recibido en canal ${channelName}:`, eventData.data);

              // Llamar al callback con los datos del evento
              callback(eventData.data);
            }
          });

          // Después del primer snapshot, procesar todos los eventos nuevos
          if (isFirstSnapshot) {
            isFirstSnapshot = false;
          }
        },
        (error) => {
          console.error(`❌ Error al escuchar canal ${channelName} en Firestore:`, error);

          // Fallback a BroadcastChannel si Firebase falla
          console.warn(`⚠️ Fallback a BroadcastChannel para ${channelName}`);
          const bc = getOrCreateChannel(channelName);
          const handler = (event: MessageEvent) => callback(event.data);
          bc.addEventListener("message", handler);
        }
      );

      activeListeners.set(listenerId, unsubscribe);

      return () => {
        unsubscribe();
        activeListeners.delete(listenerId);
        console.log(`🔥 [Firebase] Desuscrito del canal: ${channelName}`);
      };
    },

    publish(channelName: string, data: any): void {
      const bc = getOrCreateChannel(channelName);
      bc.postMessage(data);
    },

    disconnect(): void {
      // Cerrar todos los listeners activos
      activeListeners.forEach((unsub) => unsub());
      activeListeners.clear();

      // Cerrar canales
      channels.forEach((bc) => bc.close());
      channels.clear();
    },

    // Métodos específicos de Firebase
    onEquiposByLab(labId: number, callback: (equipos: Equipo[]) => void): () => void {
      const listenerId = `equipos-lab-${labId}`;

      // Si ya existe un listener, cancelarlo primero
      if (activeListeners.has(listenerId)) {
        activeListeners.get(listenerId)!();
      }

      const q = query(
        collection(db, "equipos"),
        where("laboratorioId", "==", labId)
      );

      const unsubscribe = onSnapshot(
        q,
        (snapshot) => {
          const equipos: Equipo[] = [];
          snapshot.forEach((doc) => {
            const data = doc.data();
            equipos.push({
              id: parseInt(doc.id, 10),
              laboratorioId: data.laboratorioId || null,
              aulaId: data.aulaId || null,
              estado: data.estado,
              tipo: data.tipo,
              marca: data.marca || null,
              modelo: data.modelo || null,
              rol: data.rol || null,
              codigoQR: data.codigoQR,
            });
          });
          callback(equipos);
        },
        (error) => {
          console.error(`Error al escuchar equipos del lab ${labId}:`, error);
        }
      );

      activeListeners.set(listenerId, unsubscribe);

      return () => {
        unsubscribe();
        activeListeners.delete(listenerId);
      };
    },

    onEquiposByAula(aulaId: number, callback: (equipos: Equipo[]) => void): () => void {
      const listenerId = `equipos-aula-${aulaId}`;

      // Si ya existe un listener, cancelarlo primero
      if (activeListeners.has(listenerId)) {
        activeListeners.get(listenerId)!();
      }

      const q = query(
        collection(db, "equipos"),
        where("aulaId", "==", aulaId)
      );

      const unsubscribe = onSnapshot(
        q,
        (snapshot) => {
          const equipos: Equipo[] = [];
          snapshot.forEach((doc) => {
            const data = doc.data();
            equipos.push({
              id: parseInt(doc.id, 10),
              laboratorioId: data.laboratorioId || null,
              aulaId: data.aulaId || null,
              estado: data.estado,
              tipo: data.tipo,
              marca: data.marca || null,
              modelo: data.modelo || null,
              rol: data.rol || null,
              codigoQR: data.codigoQR,
            });
          });
          callback(equipos);
        },
        (error) => {
          console.error(`Error al escuchar equipos del aula ${aulaId}:`, error);
        }
      );

      activeListeners.set(listenerId, unsubscribe);

      return () => {
        unsubscribe();
        activeListeners.delete(listenerId);
      };
    },

    onLabSummary(labId: number, callback: (summary: LabSummary | null) => void): () => void {
      // En lugar de leer lab_summaries (que no existe), calculamos en cliente
      return this.onEquiposByLab(labId, (equipos) => {
        const summary = summarizeLab(labId, equipos);
        callback(summary);
      });
    },

    onAulaSummary(aulaId: number, callback: (summary: AulaSummary | null) => void): () => void {
      // Calculamos en cliente
      return this.onEquiposByAula(aulaId, (equipos) => {
        const summary = summarizeAula(aulaId, equipos);
        callback(summary);
      });
    },
  };
}
