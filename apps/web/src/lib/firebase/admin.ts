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
  try {
    // Verificar si ya está inicializado
    const existingApps = getApps();
    if (existingApps.length > 0) {
      app = existingApps[0];
      db = getFirestore(app);
      console.log('✅ Firebase Admin: Ya inicializado');
      return;
    }

    // Opción 1: Usar el JSON completo del service account (preferido para Vercel)
    const serviceAccountKey = process.env.FIREBASE_SERVICE_ACCOUNT_KEY;

    if (serviceAccountKey) {
      try {
        const serviceAccount = JSON.parse(serviceAccountKey);

        app = initializeApp({
          credential: cert(serviceAccount),
        });

        db = getFirestore(app);
        console.log('✅ Firebase Admin SDK inicializado con Service Account');
        console.log('📧 Service Account Email:', serviceAccount.client_email);
        console.log('🆔 Project ID:', serviceAccount.project_id);
        return;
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
      return;
    }

    // Inicializar Firebase Admin con credenciales individuales
    app = initializeApp({
      credential: cert({
        projectId,
        clientEmail,
        privateKey: privateKey.replace(/\\n/g, '\n'), // Arreglar saltos de línea
      }),
    });

    db = getFirestore(app);
    console.log('✅ Firebase Admin: Inicializado correctamente con credenciales individuales');
  } catch (error) {
    console.error('❌ Error al inicializar Firebase Admin:', error);
    console.error('Stack completo:', (error as Error).stack);
    console.warn('⚠️ La aplicación continuará funcionando sin sincronización en tiempo real');
    app = null;
    db = null;
  }
}

// Intentar inicializar (no fallará si no hay credenciales)
initializeFirebaseAdmin();

// Exportar db (puede ser null en desarrollo)
export { db };
export default db;
