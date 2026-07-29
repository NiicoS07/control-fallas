/**
 * ConfiguraciÃ³n de la API para la aplicaciÃ³n de escritorio
 *
 * IMPORTANTE: Este archivo maneja la URL del servidor al que se conecta la app.
 *
 * Opciones:
 * 1. Desarrollo local: http://localhost:3000
 * 2. ProducciÃ³n: https://control-fallas.dev
 *
 * Para cambiar el servidor, modifica la variable API_BASE_URL o usa
 * una variable de entorno.
 */

// URL por defecto segÃºn el entorno
const DEFAULT_URLS = {
  development: 'http://localhost:3000',
  production: 'https://control-fallas.dev',
};

const LEGACY_PRODUCTION_URL = 'https://control-fallas.vercel.app';

/**
 * Obtiene la URL base de la API
 * Prioridad:
 * 1. Variable de entorno REACT_APP_API_URL (si estÃ¡ definida)
 * 2. LocalStorage 'api_url' (configuraciÃ³n del usuario)
 * 3. URL por defecto segÃºn NODE_ENV
 */
export function getApiUrl(): string {
  // 1. Verificar variable de entorno (Ãºtil para builds personalizados)
  // @ts-ignore - process.env es inyectado por Webpack
  if (process.env.REACT_APP_API_URL) {
    // @ts-ignore
    return process.env.REACT_APP_API_URL;
  }

  // 2. Verificar configuraciÃ³n guardada del usuario
  try {
    const savedUrl = localStorage.getItem('api_url');
    if (savedUrl) {
      if (savedUrl === LEGACY_PRODUCTION_URL) {
        localStorage.setItem('api_url', DEFAULT_URLS.production);
        return DEFAULT_URLS.production;
      }
      return savedUrl;
    }
  } catch (e) {
    console.warn('No se pudo leer api_url desde localStorage:', e);
  }

  // 3. URL por defecto
  const env = process.env.NODE_ENV === 'production' ? 'production' : 'development';
  return DEFAULT_URLS[env];
}

/**
 * Guarda la URL de la API en localStorage
 * Ãštil para permitir que los usuarios configuren su servidor
 */
export function setApiUrl(url: string): void {
  try {
    localStorage.setItem('api_url', url);
    console.log('âœ… URL de API guardada:', url);
  } catch (e) {
    console.error('Error al guardar api_url:', e);
  }
}

/**
 * Elimina la URL personalizada y vuelve al default
 */
export function resetApiUrl(): void {
  try {
    localStorage.removeItem('api_url');
    console.log('âœ… URL de API reseteada al default');
  } catch (e) {
    console.error('Error al resetear api_url:', e);
  }
}

/**
 * Verifica si el servidor estÃ¡ disponible
 */
export async function checkServerHealth(url?: string): Promise<boolean> {
  const targetUrl = url || getApiUrl();
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 5000);

  try {
    const response = await fetch(`${targetUrl}/api/health`, {
      method: 'GET',
      signal: controller.signal,
    });

    return response.ok;
  } catch (error) {
    console.error('Error al verificar servidor:', error);
    return false;
  } finally {
    clearTimeout(timeoutId);
  }
}
// Exportar la URL actual (se evalÃºa cada vez que se importa)
export const API_URL = getApiUrl();


