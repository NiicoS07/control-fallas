/**
 * Nombre de archivo de una descarga, leído de `Content-Disposition`.
 *
 * El servidor ya arma el nombre canónico (institución y día chileno, vía
 * `nombreArchivoExport`/`contentDispositionAdjunto` de `lib/export/csv.ts`) y
 * lo sanitiza; forzar un nombre propio en el cliente lo duplicaría mal y de
 * forma menos completa. Mismo patrón que `nombreArchivoDeRespuesta` de
 * `app/estadisticas/page.tsx`, pero puro (recibe el valor de la cabecera, no
 * el `Response`) para poder probarlo sin construir una respuesta real.
 *
 * `filename*=` (RFC 5987/6266, nombre con acentos codificado) se prueba
 * antes que el `filename="..."` simple, porque un servidor que manda los dos
 * pone el extendido como el nombre "de verdad" y el simple como respaldo
 * para clientes viejos.
 */
export function nombreArchivoDeDisposicion(disposition: string | null | undefined, respaldo: string): string {
  if (!disposition) return respaldo;

  const extendido = /filename\*\s*=\s*[^']*''([^;]+)/i.exec(disposition);
  if (extendido?.[1]) {
    try {
      return decodeURIComponent(extendido[1].trim());
    } catch {
      // Un valor mal codificado no debe tirar la descarga abajo: se sigue
      // con el `filename` simple o el respaldo.
    }
  }

  const simple = /filename\s*=\s*"([^"]+)"/i.exec(disposition);
  return simple?.[1] ?? respaldo;
}
