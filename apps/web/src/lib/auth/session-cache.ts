// Invalidar el cache de validación de sesión para un usuario específico
// Esto fuerza a que la próxima validación consulte la DB
export function invalidateUserSessionCache(userId: string) {
  // Este módulo será importado por el config de auth y los endpoints
  // Usamos un Map global compartido
  if (typeof global !== 'undefined') {
    const cache = (global as any).userValidationCache;
    if (cache && cache instanceof Map) {
      cache.delete(userId);
      console.log(`🗑️ Cache de sesión invalidado para usuario: ${userId}`);
    }
  }
}

// Inicializar cache global
if (typeof global !== 'undefined' && !(global as any).userValidationCache) {
  (global as any).userValidationCache = new Map<string, { isValid: boolean; timestamp: number }>();
}
