/**
 * Publisher para eventos de tiempo real (servidor)
 * En desarrollo: solo loguea (BroadcastChannel se maneja en cliente)
 * En producción: publica a Firebase
 */

/**
 * Publica un evento de actualización
 * IMPORTANTE: En modo desarrollo/local, BroadcastChannel se maneja desde el CLIENTE
 * porque el servidor no tiene acceso al DOM/navegador.
 *
 * La publicación real ocurre en:
 * - Cliente web: Después de hacer PUT/POST, publica manualmente el evento
 * - Cliente desktop: Ya está implementado en ReporteFallaModal.tsx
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

  // Si es Firebase (producción), publicar a Firestore
  if (provider === 'firebase') {
    console.log(`🔥 Intentando publicar a Firebase...`);
    try {
      // Importación dinámica para evitar errores en desarrollo
      const { db } = await import('@/lib/firebase/admin');

      console.log(`🔥 Firebase Admin DB:`, db ? 'Inicializado' : 'NULL');

      if (!db) {
        console.warn('⚠️ Firebase admin DB no está inicializado');
        return;
      }

      const eventDoc = {
        channel,
        data,
        timestamp: new Date().toISOString(),
      };

      console.log(`🔥 Escribiendo en Firestore:`, eventDoc);

      const docRef = await db.collection('events').add(eventDoc);
      console.log(`✅ Firebase: Evento publicado en ${channel} con ID ${docRef.id}`, data);
    } catch (error) {
      console.error('❌ Error al publicar evento a Firebase:', error);
      // No fallar la operación principal si Firebase falla
    }
  }
}
