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

  // En modo broadcast (desarrollo), el evento se publica desde el cliente
  // Este log ayuda a debuggear desde el servidor
  if (provider === 'broadcast') {
    console.log(`📢 [Servidor] Evento para ${channel}:`, data);
    console.log(`ℹ️  En desarrollo, el cliente debe publicar este evento manualmente`);
    return;
  }

  // Si es Firebase (producción), publicar a Firestore
  if (provider === 'firebase') {
    try {
      // Importación dinámica para evitar errores en desarrollo
      const { db } = await import('@/lib/firebase/admin');

      if (!db) {
        console.warn('Firebase admin DB no está inicializado');
        return;
      }

      await db.collection('events').add({
        channel,
        data,
        timestamp: new Date().toISOString(),
      });
      console.log(`📢 Firebase: Evento publicado en ${channel}`, data);
    } catch (error) {
      console.error('Error al publicar evento a Firebase:', error);
      // No fallar la operación principal si Firebase falla
    }
  }
}
