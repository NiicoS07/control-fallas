/**
 * Heurística de contraste del logo contra el color principal (ticket
 * fondo-logo-branding): aviso no bloqueante en el editor cuando el fondo
 * está apagado y el logo se perdería contra el color principal (caso
 * INACAP: cuadrado rojo sobre navbar rojo). No es WCAG/CIE, es una
 * proporción simple de píxeles opacos "cercanos" al color principal en
 * espacio RGB — basta para sugerir "activa el fondo", no para medir
 * contraste con precisión.
 */

export type RgbColor = { r: number; g: number; b: number };

export function hexToRgb(hex: string): RgbColor {
  const normalized = hex.replace('#', '');
  return {
    r: parseInt(normalized.slice(0, 2), 16),
    g: parseInt(normalized.slice(2, 4), 16),
    b: parseInt(normalized.slice(4, 6), 16),
  };
}

// Píxeles con este alfa o menos se consideran transparentes y no cuentan.
const ALPHA_THRESHOLD = 16;
// Distancia euclidiana en RGB (0-441.67) bajo la cual un píxel se considera
// "cercano" al color principal.
const CLOSE_DISTANCE = 60;
// A partir de esta proporción de píxeles opacos cercanos al color principal,
// se considera que el logo tiene poco contraste.
const LOW_CONTRAST_RATIO_THRESHOLD = 0.6;

/**
 * Proporción de píxeles opacos del logo cuyo color está cerca del color
 * principal. `pixels` es un buffer RGBA plano (como el de
 * `ImageData.data`). Devuelve 0 si no hay ningún píxel opaco (logo
 * totalmente transparente o buffer vacío).
 */
export function estimateLowContrastRatio(pixels: ArrayLike<number>, primaryColor: string): number {
  const primary = hexToRgb(primaryColor);
  let opaque = 0;
  let close = 0;
  for (let i = 0; i + 3 < pixels.length; i += 4) {
    const alpha = pixels[i + 3];
    if (alpha <= ALPHA_THRESHOLD) continue;
    opaque += 1;
    const dr = pixels[i] - primary.r;
    const dg = pixels[i + 1] - primary.g;
    const db = pixels[i + 2] - primary.b;
    const distance = Math.sqrt(dr * dr + dg * dg + db * db);
    if (distance <= CLOSE_DISTANCE) close += 1;
  }
  if (opaque === 0) return 0;
  return close / opaque;
}

export function hasLowContrast(ratio: number): boolean {
  return ratio >= LOW_CONTRAST_RATIO_THRESHOLD;
}

function loadImageElement(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('No se pudo cargar el logo para muestrearlo'));
    img.src = url;
  });
}

const SAMPLE_SIZE = 32;

/**
 * Muestrea el logo en un canvas y calcula la proporción de píxeles cercanos
 * al color principal. Devuelve `null` si el logo no se puede muestrear (no
 * carga, o el canvas queda "tainted" por CORS) — en ese caso el editor no
 * debe mostrar el aviso, según el ticket.
 */
export async function sampleLogoLowContrastRatio(imageUrl: string, primaryColor: string): Promise<number | null> {
  try {
    const img = await loadImageElement(imageUrl);
    const canvas = document.createElement('canvas');
    canvas.width = SAMPLE_SIZE;
    canvas.height = SAMPLE_SIZE;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.clearRect(0, 0, SAMPLE_SIZE, SAMPLE_SIZE);
    ctx.drawImage(img, 0, 0, SAMPLE_SIZE, SAMPLE_SIZE);
    let data: Uint8ClampedArray;
    try {
      data = ctx.getImageData(0, 0, SAMPLE_SIZE, SAMPLE_SIZE).data;
    } catch {
      return null;
    }
    return estimateLowContrastRatio(data, primaryColor);
  } catch {
    return null;
  }
}
