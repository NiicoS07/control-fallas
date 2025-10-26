/**
 * Script para limpiar eventos antiguos de Firebase Firestore
 *
 * Uso:
 * 1. Asegúrate de tener FIREBASE_SERVICE_ACCOUNT_KEY en .env o .env.local
 * 2. Ejecuta: npx tsx apps/web/scripts/cleanup-firebase-events.ts
 */

import { config } from 'dotenv';
import { resolve } from 'path';
import { initializeApp, cert, getApps } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

// Cargar variables de entorno desde .env.local o .env
config({ path: resolve(process.cwd(), 'apps/web/.env.local') });
config({ path: resolve(process.cwd(), 'apps/web/.env') });

async function cleanupOldEvents() {
  try {
    console.log('🧹 Iniciando limpieza de eventos antiguos...');

    // Inicializar Firebase Admin
    const existingApps = getApps();
    let app;

    if (existingApps.length > 0) {
      app = existingApps[0];
    } else {
      const serviceAccountKey = process.env.FIREBASE_SERVICE_ACCOUNT_KEY;

      if (!serviceAccountKey) {
        console.error('❌ FIREBASE_SERVICE_ACCOUNT_KEY no está configurada');
        process.exit(1);
      }

      const serviceAccount = JSON.parse(serviceAccountKey);

      app = initializeApp({
        credential: cert(serviceAccount),
      });
    }

    const db = getFirestore(app);
    console.log('✅ Firebase Admin inicializado');

    // Obtener todos los eventos
    const eventsSnapshot = await db.collection('events').get();
    console.log(`📊 Total de eventos encontrados: ${eventsSnapshot.size}`);

    if (eventsSnapshot.empty) {
      console.log('✅ No hay eventos para limpiar');
      return;
    }

    // Calcular fecha límite (mantener solo últimos 5 minutos)
    const fiveMinutesAgo = Date.now() - (5 * 60 * 1000);

    let deletedCount = 0;
    const batch = db.batch();
    let batchCount = 0;
    const MAX_BATCH_SIZE = 500;

    for (const doc of eventsSnapshot.docs) {
      const data = doc.data();
      const eventTime = data.timestampMs || new Date(data.timestamp).getTime();

      // Si el evento es antiguo, eliminarlo
      if (eventTime < fiveMinutesAgo) {
        batch.delete(doc.ref);
        batchCount++;
        deletedCount++;

        // Firebase tiene límite de 500 operaciones por batch
        if (batchCount >= MAX_BATCH_SIZE) {
          await batch.commit();
          console.log(`🗑️  Eliminados ${batchCount} eventos...`);
          batchCount = 0;
        }
      }
    }

    // Commit del batch final
    if (batchCount > 0) {
      await batch.commit();
    }

    console.log(`✅ Limpieza completada: ${deletedCount} eventos eliminados`);
    console.log(`📊 Eventos restantes: ${eventsSnapshot.size - deletedCount}`);

  } catch (error) {
    console.error('❌ Error durante la limpieza:', error);
    process.exit(1);
  }
}

// Ejecutar
cleanupOldEvents()
  .then(() => {
    console.log('✅ Script completado exitosamente');
    process.exit(0);
  })
  .catch((error) => {
    console.error('❌ Error fatal:', error);
    process.exit(1);
  });
