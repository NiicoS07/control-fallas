/**
 * Firebase Admin SDK para sincronización en tiempo real en producción
 *
 * IMPORTANTE: Este módulo solo se activa en producción cuando las credenciales
 * están configuradas. En desarrollo local, retorna null y los eventos se manejan
 * con BroadcastChannel en el cliente.
 */

import { getApps, initializeApp, cert, App } from 'firebase-admin/app';
import { getFirestore, Firestore } from 'firebase-admin/firestore';

let app: App | null = null;
let db: Firestore | null = null;

/**
 * Inicializa Firebase Admin solo si las credenciales están configuradas
 */
function initializeFirebaseAdmin(): void {
  // Solo inicializar si hay credenciales configuradas
  const projectId = process.env.FIREBASE_PROJECT_ID;
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
  const privateKey = process.env.FIREBASE_PRIVATE_KEY;

  // Si no hay credenciales, no inicializar (desarrollo local)
  if (!projectId || !clientEmail || !privateKey) {
    console.log('📢 Firebase Admin: Credenciales no configuradas, modo BroadcastChannel activo');
    return;
  }

  try {
    // Verificar si ya está inicializado
    const existingApps = getApps();
    if (existingApps.length > 0) {
      app = existingApps[0];
      db = getFirestore(app);
      console.log('✅ Firebase Admin: Ya inicializado');
      return;
    }

    // Inicializar Firebase Admin
    app = initializeApp({
      credential: cert({
        projectId,
        clientEmail,
        privateKey: privateKey.replace(/\\n/g, '\n'), // Arreglar saltos de línea
      }),
    });

    db = getFirestore(app);
    console.log('✅ Firebase Admin: Inicializado correctamente');
  } catch (error) {
    console.error('❌ Error al inicializar Firebase Admin:', error);
    app = null;
    db = null;
  }
}

// Intentar inicializar (no fallará si no hay credenciales)
initializeFirebaseAdmin();

// Exportar db (puede ser null en desarrollo)
export { db };
export default db;
