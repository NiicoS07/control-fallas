/**
 * Publisher para eventos de tiempo real (servidor)
 * En desarrollo: solo loguea (BroadcastChannel se maneja en cliente)
 * Domain events are persisted in the transactional outbox. This legacy
 * helper remains deliberately side-effect free; the realtime worker owns
 * Socket.IO and FCM delivery.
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
 */
export async function publishEvent(channel: string, data: any): Promise<void> {
  console.info(`[realtime outbox] ${channel}`, data);
}
