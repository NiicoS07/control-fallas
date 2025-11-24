/**
 * Publisher para eventos de tiempo real (servidor)
 * En desarrollo: solo loguea (BroadcastChannel se maneja en cliente)
 * En producción: publica a Firebase Firestore
 */

/**
 * Publica un evento relacionado con tickets en múltiples canales
 * Esto asegura que tanto la lista de tickets como el mapa de equipos se actualicen
 */
export async function publishTicketEvent(data: any): Promise<void> {
  // Publicar en canal específico de tickets
  await publishEvent('tickets-updated', data);

  // También publicar en canal de equipos para actualizar el mapa
  await publishEvent('equipos-updated', data);
}

/**
 * Publica un evento de actualización
 *
 * En desarrollo (broadcast):
 *   - El servidor solo loguea el evento
 *   - El cliente publica el evento via BroadcastChannel después de la operación
 *
 * En producción (firebase):
 *   - El servidor escribe el evento en Firestore
 *   - Todos los clientes conectados reciben el evento en tiempo real via onSnapshot
 */
export async function publishEvent(channel: string, data: any): Promise<void> {
  const provider = process.env.NEXT_PUBLIC_REALTIME_PROVIDER || 'broadcast';

  console.log(`🔍 [publishEvent] Provider: ${provider}, Channel: ${channel}`);

  // En modo broadcast (desarrollo), el evento se publica desde el cliente
  // Este log ayuda a debuggear desde el servidor
  if (provider === 'broadcast') {
    console.log(`📢 [Servidor] Evento para ${channel}:`, data);
    console.log(`ℹ️  En desarrollo, el cliente debe publicar este evento manualmente`);
    return;
  }

  // Si es Firebase (producción), publicar a Firestore Y Realtime Database
  if (provider === 'firebase') {
    console.log(`🔥 Intentando publicar a Firebase...`);
    try {
      // Importación dinámica para evitar errores en desarrollo
      let db = null;
      let realtimeDb = null;
      try {
        const { getDB, getRealtimeDB } = await import('@/lib/firebase/admin');
        db = getDB();
        realtimeDb = getRealtimeDB();
      } catch (importError) {
        console.error('❌ Error al importar Firebase Admin:', importError);
        console.warn('⚠️ Continuando sin sincronización en tiempo real');
        return;
      }

      console.log(`🔥 Firebase Admin DB:`, db ? 'Inicializado' : 'NULL');
      console.log(`🔥 Firebase Realtime DB:`, realtimeDb ? 'Inicializado' : 'NULL');

      if (!db && !realtimeDb) {
        console.warn('⚠️ Firebase admin DB no está inicializado, saltando publicación');
        return;
      }

      const eventDoc = {
        channel,
        data,
        timestamp: new Date().toISOString(),
        timestampMs: Date.now(),
      };

      // 1. Publicar a Firestore (para Desktop)
      if (db) {
        console.log(`🔥 Escribiendo en Firestore (colección 'events'):`, eventDoc);

        const docRef = await db.collection('events').add(eventDoc);
        console.log(`✅ Firestore: Evento publicado con ID ${docRef.id}`);
        console.log(`   Canal: ${channel}`);
        console.log(`   Data:`, JSON.stringify(data, null, 2));

        // Auto-limpiar eventos antiguos (agresivo: mantener solo últimos 5 minutos)
        // Esto evita acumulación y loops infinitos al reconectar
        const fiveMinutesAgo = Date.now() - (5 * 60 * 1000);
        const oldEvents = await db.collection('events')
          .where('timestampMs', '<', fiveMinutesAgo)
          .limit(500)
          .get();

        if (!oldEvents.empty) {
          console.log(`🧹 Limpiando ${oldEvents.size} eventos antiguos (>5 min)...`);
          const batch = db.batch();
          oldEvents.docs.forEach((doc) => batch.delete(doc.ref));
          await batch.commit();
          console.log(`✅ ${oldEvents.size} eventos antiguos eliminados`);
        }
      }

      // 2. Publicar a Realtime Database (para Mobile)
      if (realtimeDb) {
        console.log(`🔥 Escribiendo en Realtime Database (nodo '${channel}'):`, data);

        await realtimeDb.ref(channel).set({
          ...data,
          timestamp: new Date().toISOString(),
          timestampMs: Date.now(),
        });

        console.log(`✅ Realtime Database: Evento publicado en nodo '${channel}'`);
      }

    } catch (error) {
      console.error('❌ Error al publicar evento a Firebase:', error);
      console.error('   Stack:', (error as Error).stack);
      // No fallar la operación principal si Firebase falla
    }
  }
}
