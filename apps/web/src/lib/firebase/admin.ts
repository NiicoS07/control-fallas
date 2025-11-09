/**
 * Firebase Admin SDK para sincronización en tiempo real en producción
 *
 * IMPORTANTE: Este módulo solo se activa en producción cuando las credenciales
 * están configuradas. En desarrollo local, retorna null y los eventos se manejan
 * con BroadcastChannel en el cliente.
 */

import { getApps, initializeApp, cert, App } from 'firebase-admin/app';
import { getFirestore, Firestore } from 'firebase-admin/firestore';
import { getDatabase, Database } from 'firebase-admin/database';

let app: App | null = null;
let db: Firestore | null = null;
let realtimeDb: Database | null = null;
let initializationAttempted = false;
let initializationFailed = false;

/**
 * Inicializa Firebase Admin solo si las credenciales están configuradas
 * Se ejecuta solo una vez (lazy initialization)
 */
function initializeFirebaseAdmin(): Firestore | null {
  // Si ya se intentó inicializar y falló, no volver a intentar
  if (initializationFailed) {
    return null;
  }

  // Si ya está inicializado, retornar db existente
  if (initializationAttempted && db) {
    return db;
  }

  // Marcar que ya se intentó inicializar (aunque falle)
  initializationAttempted = true;

  try {
    // Verificar si ya está inicializado
    const existingApps = getApps();
    if (existingApps.length > 0) {
      app = existingApps[0];
      db = getFirestore(app);
      console.log('✅ Firebase Admin: Ya inicializado');
      return db;
    }

    // Opción 1: Usar el JSON completo del service account (preferido para Vercel)
    const serviceAccountKey = process.env.FIREBASE_SERVICE_ACCOUNT_KEY;

    if (serviceAccountKey) {
      try {
        const serviceAccount = JSON.parse(serviceAccountKey);

        // Construir databaseURL si no está en service account
        const databaseURL = process.env.FIREBASE_DATABASE_URL ||
                          `https://${serviceAccount.project_id}-default-rtdb.firebaseio.com`;

        app = initializeApp({
          credential: cert(serviceAccount),
          databaseURL: databaseURL,
        });

        db = getFirestore(app);
        realtimeDb = getDatabase(app);
        console.log('✅ Firebase Admin SDK inicializado con Service Account');
        console.log('📧 Service Account Email:', serviceAccount.client_email);
        console.log('🆔 Project ID:', serviceAccount.project_id);
        console.log('🔥 Realtime Database URL:', databaseURL);
        return db;
      } catch (parseError) {
        console.error('❌ Error al parsear FIREBASE_SERVICE_ACCOUNT_KEY:', parseError);
        console.warn('⚠️ Continuando sin Firebase Admin...');
      }
    }

    // Opción 2: Usar credenciales individuales (fallback para desarrollo local)
    const projectId = process.env.FIREBASE_PROJECT_ID;
    const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
    const privateKey = process.env.FIREBASE_PRIVATE_KEY;

    // Si no hay credenciales, no inicializar (desarrollo local)
    if (!projectId || !clientEmail || !privateKey) {
      console.log('📢 Firebase Admin: Credenciales no configuradas, modo BroadcastChannel activo');
      initializationFailed = true;
      return null;
    }

    // Inicializar Firebase Admin con credenciales individuales
    const databaseURL = process.env.FIREBASE_DATABASE_URL ||
                      `https://${projectId}-default-rtdb.firebaseio.com`;

    app = initializeApp({
      credential: cert({
        projectId,
        clientEmail,
        privateKey: privateKey.replace(/\\n/g, '\n'), // Arreglar saltos de línea
      }),
      databaseURL: databaseURL,
    });

    db = getFirestore(app);
    realtimeDb = getDatabase(app);
    console.log('✅ Firebase Admin: Inicializado correctamente con credenciales individuales');
    console.log('🔥 Realtime Database URL:', databaseURL);
    return db;
  } catch (error) {
    console.error('❌ Error al inicializar Firebase Admin:', error);
    console.error('Stack completo:', (error as Error).stack);
    console.warn('⚠️ La aplicación continuará funcionando sin sincronización en tiempo real');
    initializationFailed = true;
    app = null;
    db = null;
    return null;
  }
}

/**
 * Obtiene la instancia de Firestore (inicializa lazy si es necesario)
 */
export function getDB(): Firestore | null {
  if (!initializationAttempted) {
    return initializeFirebaseAdmin();
  }
  return db;
}

/**
 * Obtiene la instancia de Realtime Database (inicializa lazy si es necesario)
 */
export function getRealtimeDB(): Database | null {
  if (!initializationAttempted) {
    initializeFirebaseAdmin();
  }
  return realtimeDb;
}

// ⚠️ NO INICIALIZAR AUTOMÁTICAMENTE al importar el módulo
// Solo exportar la función getter
export { getDB as db };
export default getDB;
