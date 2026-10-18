/**
 * Rasterización en el navegador de la variante PNG del logo del branding
 * (ticket logo-png-branding): se hace acá, al publicar, en vez de en el
 * servidor, para no agregar una dependencia nativa de canvas al backend.
 * El servidor solo valida los bytes PNG resultantes (`validatePngVariantFile`).
 */
import { sanitizeSvg, SvgSanitizeError } from '@/lib/platform/svg-sanitizer';
import { MAX_LOGO_PNG_DIMENSION } from '@/lib/platform/logo-png-limits';

export class LogoRasterizeError extends Error {}

export const LOGO_PNG_MAX_DIMENSION = MAX_LOGO_PNG_DIMENSION;

/**
 * Si `file` es SVG, lo pasa por el mismo saneador que usa el servidor
 * (`svg-sanitizer.ts`, puro — sin dependencias de Node) antes de rasterizar.
 * La decisión del ticket es que el PNG nunca se rasteriza desde un SVG sin
 * sanear: sin esto, un `<image>`/`<script>` que el saneador descarta en todo
 * el resto del sistema igual terminaría visible en el PNG (y por lo tanto en
 * el PDF y en el correo). Para cualquier otro formato, devuelve `file` igual.
 */
export async function sanitizeSvgFileForRaster(file: File): Promise<File> {
  if (file.type !== 'image/svg+xml') return file;
  const bytes = new Uint8Array(await file.arrayBuffer());
  try {
    const sanitized = sanitizeSvg(bytes);
    return new File([new Uint8Array(sanitized)], file.name, { type: 'image/svg+xml' });
  } catch (error) {
    throw new LogoRasterizeError(error instanceof SvgSanitizeError ? `El SVG no es valido: ${error.message}` : 'No se pudo sanear el SVG antes de rasterizarlo');
  }
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new LogoRasterizeError('No se pudo cargar el logo para rasterizarlo'));
    img.src = url;
  });
}

/** Rasteriza un archivo (SVG o WebP) a un PNG acotado a `maxDimension` px de lado. Si es SVG, siempre se sanea primero. */
export async function rasterizeLogoToPng(file: File, maxDimension = LOGO_PNG_MAX_DIMENSION): Promise<File> {
  const source = await sanitizeSvgFileForRaster(file);
  const url = URL.createObjectURL(source);
  try {
    const img = await loadImage(url);
    const naturalWidth = img.naturalWidth || 512;
    const naturalHeight = img.naturalHeight || 512;
    const scale = Math.min(1, maxDimension / Math.max(naturalWidth, naturalHeight));
    const width = Math.max(1, Math.round(naturalWidth * scale));
    const height = Math.max(1, Math.round(naturalHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new LogoRasterizeError('El navegador no pudo preparar el canvas para rasterizar el logo');
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    const pngBlob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((result) => (result ? resolve(result) : reject(new LogoRasterizeError('No se pudo generar el PNG del logo'))), 'image/png');
    });
    return new File([pngBlob], 'logo.png', { type: 'image/png' });
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Descarga el logo ya publicado (endpoint público, sin sesión) para generar su variante sin pedirle el archivo de nuevo al admin. */
export async function fetchPublishedLogoAsFile(assetId: string, mimeType: string): Promise<File> {
  const response = await fetch(`/api/public/branding-assets/${assetId}`);
  if (!response.ok) throw new LogoRasterizeError('No se pudo descargar el logo publicado');
  const blob = await response.blob();
  return new File([blob], 'logo', { type: mimeType });
}
