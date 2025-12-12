/**
 * Cliente de tiempo real para sincronización en la web (Firebase)
 *
 * Este módulo maneja la suscripción a eventos de Firebase Firestore
 * para recibir actualizaciones en tiempo real.
 */

'use client';

import { initializeApp, getApps, type FirebaseApp } from 'firebase/app';
import { getFirestore, collection, onSnapshot, query, orderBy, limit, where, type Firestore, type Unsubscribe } from 'firebase/firestore';

// Tipo de función de callback para eventos
type EventCallback = (data: any) => void;

// Configuración de Firebase (desde variables de entorno públicas)
const firebaseConfig = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
};

// Variables globales para Firebase
let firebaseApp: FirebaseApp | null = null;
let firestore: Firestore | null = null;

/**
 * Inicializa Firebase si está configurado
 */
function initializeFirebase(): boolean {
  // Si ya está inicializado, retornar true
  if (firebaseApp && firestore) {
    return true;
  }

  // Verificar si hay configuración
  if (!firebaseConfig.projectId || !firebaseConfig.apiKey) {
    console.log('📢 Firebase no configurado en la web');
    return false;
  }

  // Verificar si el provider es firebase
  const provider = process.env.NEXT_PUBLIC_REALTIME_PROVIDER || 'broadcast';
  if (provider !== 'firebase') {
    console.log('📢 Web usando modo BroadcastChannel (desarrollo)');
    return false;
  }

  try {
    // Verificar si ya existe una app
    const existingApps = getApps();
    if (existingApps.length > 0) {
      firebaseApp = existingApps[0];
    } else {
      firebaseApp = initializeApp(firebaseConfig);
    }

    firestore = getFirestore(firebaseApp);
    console.log('✅ Firebase inicializado en Web');
    return true;
  } catch (error) {
    console.error('❌ Error al inicializar Firebase en Web:', error);
    return false;
  }
}

/**
 * Cliente de tiempo real para la web
 */
class RealtimeWebClient {
  private useFirebase: boolean;
  private firestoreUnsubscribers: Map<string, Unsubscribe>;
  private processedEventIds: Set<string> = new Set();

  constructor() {
    this.useFirebase = initializeFirebase();
    this.firestoreUnsubscribers = new Map();
  }

  /**
   * Suscribirse a un canal para escuchar eventos
   */
  subscribe(channel: string, callback: EventCallback): () => void {
    if (this.useFirebase && firestore) {
      return this.subscribeFirestore(channel, callback);
    } else {
      console.log(`📢 Web: Firebase no disponible, no se escuchan eventos de ${channel}`);
      return () => {};
    }
  }

  /**
   * Suscripción via Firebase Firestore
   */
  private subscribeFirestore(channel: string, callback: EventCallback): () => void {
    if (!firestore) {
      console.warn('Firestore no está disponible');
      return () => {};
    }

    try {
      const eventsRef = collection(firestore, 'events');
      // Solo escuchar eventos de los últimos 2 minutos (optimizado para velocidad)
      const twoMinutesAgo = Date.now() - (2 * 60 * 1000);
      const q = query(
        eventsRef,
        where('channel', '==', channel),
        where('timestampMs', '>', twoMinutesAgo),
        orderBy('timestampMs', 'desc'),
        limit(10)
      );

      let isFirstSnapshot = true;
      const subscriptionTime = Date.now();

      const unsubscribe = onSnapshot(q, (snapshot) => {
        snapshot.docChanges().forEach((change) => {
          if (change.type === 'added') {
            const eventData = change.doc.data();
            const eventId = change.doc.id;

            // Verificar que sea del canal correcto
            if (eventData.channel === channel) {
              // Evitar procesar el mismo evento dos veces
              if (this.processedEventIds.has(eventId)) {
                return;
              }

              // CRÍTICO: En el primer snapshot, IGNORAR TODOS los eventos anteriores a la suscripción
              // Solo procesar eventos que ocurran DESPUÉS de suscribirse
              if (isFirstSnapshot) {
                const eventTime = eventData.timestampMs || new Date(eventData.timestamp).getTime();

                // Si el evento es anterior a la suscripción, solo marcarlo como procesado
                if (eventTime < subscriptionTime) {
                  this.processedEventIds.add(eventId);
                  return;
                }
              }

              this.processedEventIds.add(eventId);
              console.log(`🔥 [Firebase] Evento recibido en canal ${channel}:`, eventData.data);
              callback(eventData.data);
            }
          }
        });

        // Después del primer snapshot, procesar todos los eventos nuevos
        if (isFirstSnapshot) {
          console.log(`✅ [Firebase] Suscrito al canal ${channel} (ignorando eventos anteriores)`);
          isFirstSnapshot = false;
        }
      }, (error) => {
        console.error('❌ Error en suscripción Firestore (Web):', error);
      });

      this.firestoreUnsubscribers.set(channel, unsubscribe);

      // Retornar función para desuscribirse
      return () => {
        unsubscribe();
        this.firestoreUnsubscribers.delete(channel);
        console.log(`📡 Web: Desuscrito de Firestore channel ${channel}`);
      };
    } catch (error) {
      console.error('Error al suscribirse a Firestore (Web):', error);
      return () => {};
    }
  }

  /**
   * Limpiar todas las suscripciones
   */
  cleanup(): void {
    // Cancelar todas las suscripciones de Firestore
    this.firestoreUnsubscribers.forEach((unsubscribe, channel) => {
      unsubscribe();
      console.log(`📡 Web: Firestore ${channel} desuscrito`);
    });
    this.firestoreUnsubscribers.clear();
  }
}

// Singleton
let realtimeClient: RealtimeWebClient | null = null;

/**
 * Obtener el cliente de tiempo real (singleton)
 */
export function getRealtimeClient(): RealtimeWebClient {
  if (!realtimeClient) {
    realtimeClient = new RealtimeWebClient();
  }
  return realtimeClient;
}

/**
 * Verificar si se está usando Firebase
 */
export function isFirebaseProvider(): boolean {
  const client = getRealtimeClient();
  return (client as any).useFirebase;
}
