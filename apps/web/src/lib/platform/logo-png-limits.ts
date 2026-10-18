/**
 * Límite de dimensiones de la variante PNG del logo del branding, compartido
 * entre el navegador (rasteriza y recorta a este tamaño) y el servidor
 * (rechaza cualquier cosa por encima de esto). Vive en su propio módulo, sin
 * ningún import, porque el resto de `branding.ts` usa `crypto`/`zlib` de
 * Node y no se puede empaquetar para el cliente.
 */
export const MAX_LOGO_PNG_DIMENSION = 1024;
