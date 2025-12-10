/**
 * Cliente de tiempo real para sincronización (Firebase o BroadcastChannel)
 *
 * Este módulo detecta automáticamente qué sistema usar:
 * - Firebase: Para producción (configurado desde Vercel)
 * - BroadcastChannel: Para desarrollo local
 */

import { initializeApp, getApps, type FirebaseApp } from 'firebase/app';
import { getFirestore, collection, onSnapshot, query, where, orderBy, limit, type Firestore, type Unsubscribe } from 'firebase/firestore';

// Tipo de función de callback para eventos
type EventCallback = (data: any) => void;

// Configuración de Firebase (debe venir desde variables de entorno en producción)
const firebaseConfig = {
  apiKey: process.env.REACT_APP_FIREBASE_API_KEY,
  authDomain: process.env.REACT_APP_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.REACT_APP_FIREBASE_PROJECT_ID,
  storageBucket: process.env.REACT_APP_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: process.env.REACT_APP_FIREBASE_MESSAGING_SENDER_ID,
  appId: process.env.REACT_APP_FIREBASE_APP_ID,
  databaseURL: process.env.REACT_APP_FIREBASE_DATABASE_URL,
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
    console.log('📢 Firebase no configurado, usando BroadcastChannel');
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
    console.log('✅ Firebase inicializado en Desktop');
    return true;
  } catch (error) {
    console.error('❌ Error al inicializar Firebase:', error);
    return false;
  }
}

/**
 * Cliente de tiempo real que abstrae Firebase o BroadcastChannel
 */
class RealtimeClient {
  private useFirebase: boolean;
  private broadcastChannels: Map<string, BroadcastChannel>;
  private firestoreUnsubscribers: Map<string, Unsubscribe>;

  constructor() {
    this.useFirebase = initializeFirebase();
    this.broadcastChannels = new Map();
    this.firestoreUnsubscribers = new Map();

    // Log visible para saber qué sistema se está usando
    if (this.useFirebase) {
      console.log('🔥 DESKTOP: Usando Firebase para tiempo real');
    } else {
      console.log('📡 DESKTOP: Usando BroadcastChannel para tiempo real (solo funciona en el mismo navegador)');
    }
  }

  /**
   * Suscribirse a un canal para escuchar eventos
   */
  subscribe(channel: string, callback: EventCallback): () => void {
    if (this.useFirebase && firestore) {
      return this.subscribeFirestore(channel, callback);
    } else {
      return this.subscribeBroadcastChannel(channel, callback);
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
      // Solo escuchar eventos de los últimos 10 minutos para evitar leer cientos de eventos viejos
      const tenMinutesAgo = Date.now() - (10 * 60 * 1000);

      const eventsRef = collection(firestore, 'events');
      const eventsQuery = query(
        eventsRef,
        where('timestampMs', '>', tenMinutesAgo),
        where('channel', '==', channel),
        orderBy('timestampMs', 'desc'),
        limit(50) // Máximo 50 eventos por canal
      );

      console.log(`🔍 Desktop: Escuchando eventos de ${channel} (últimos 10 min)`);

      const unsubscribe = onSnapshot(eventsQuery, (snapshot) => {
        snapshot.docChanges().forEach((change) => {
          if (change.type === 'added') {
            const eventData = change.doc.data();
            console.log(`🔔 Desktop (Firebase): Evento recibido en ${channel}`, eventData.data);
            callback(eventData.data);
          }
        });
      }, (error) => {
        console.error('Error en suscripción Firestore:', error);
      });

      this.firestoreUnsubscribers.set(channel, unsubscribe);

      // Retornar función para desuscribirse
      return () => {
        unsubscribe();
        this.firestoreUnsubscribers.delete(channel);
        console.log(`📡 Desktop: Desuscrito de Firestore channel ${channel}`);
      };
    } catch (error) {
      console.error('Error al suscribirse a Firestore:', error);
      return () => {};
    }
  }

  /**
   * Suscripción via BroadcastChannel
   */
  private subscribeBroadcastChannel(channel: string, callback: EventCallback): () => void {
    try {
      // Verificar si ya existe el canal
      let bc = this.broadcastChannels.get(channel);

      if (!bc) {
        bc = new BroadcastChannel(channel);
        this.broadcastChannels.set(channel, bc);
        console.log(`📡 Desktop: Escuchando BroadcastChannel ${channel}`);
      }

      const handler = (event: MessageEvent) => {
        console.log(`🔔 Desktop (BroadcastChannel): Evento recibido en ${channel}`, event.data);
        callback(event.data);
      };

      bc.addEventListener('message', handler);

      // Retornar función para desuscribirse
      return () => {
        bc?.removeEventListener('message', handler);
        bc?.close();
        this.broadcastChannels.delete(channel);
        console.log(`📡 Desktop: Desuscrito de BroadcastChannel ${channel}`);
      };
    } catch (error) {
      console.error('Error al crear BroadcastChannel:', error);
      return () => {};
    }
  }

  /**
   * Publicar un evento (solo para BroadcastChannel, Firebase se publica desde el servidor)
   */
  publish(channel: string, data: any): void {
    if (this.useFirebase) {
      // En Firebase, los eventos se publican desde el servidor
      console.log('📢 Desktop: Firebase activo, eventos se publican desde el servidor');
      return;
    }

    try {
      const bc = new BroadcastChannel(channel);
      bc.postMessage(data);
      console.log(`📢 Desktop: Evento publicado en ${channel}`, data);
      setTimeout(() => bc.close(), 100);
    } catch (error) {
      console.error('Error al publicar evento:', error);
    }
  }

  /**
   * Limpiar todas las suscripciones
   */
  cleanup(): void {
    // Cerrar todos los BroadcastChannels
    this.broadcastChannels.forEach((bc, channel) => {
      bc.close();
      console.log(`📡 Desktop: BroadcastChannel ${channel} cerrado`);
    });
    this.broadcastChannels.clear();

    // Cancelar todas las suscripciones de Firestore
    this.firestoreUnsubscribers.forEach((unsubscribe, channel) => {
      unsubscribe();
      console.log(`📡 Desktop: Firestore ${channel} desuscrito`);
    });
    this.firestoreUnsubscribers.clear();
  }
}

// Singleton
let realtimeClient: RealtimeClient | null = null;

/**
 * Obtener el cliente de tiempo real (singleton)
 */
export function getRealtimeClient(): RealtimeClient {
  if (!realtimeClient) {
    realtimeClient = new RealtimeClient();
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
