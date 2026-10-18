/**
 * Decide si el logo publicado (`TenantBrandingAsset`) se puede incrustar en
 * jsPDF (RF045).
 *
 * jsPDF dibuja PNG y WEBP de forma nativa (`doc.addImage`). SVG no: la única
 * vía que trae el propio jsPDF es `canvg` (dependencia opcional, sin binarios
 * nativos), pero `canvg` necesita un `CanvasRenderingContext2D` real para
 * rasterizar, y eso en Node exige un paquete de canvas (`canvas`,
 * `@napi-rs/canvas`) con bindings nativos — ninguno está en el repo. Agregar
 * uno solo para este caso es una dependencia pesada y frágil de compilar para
 * un capstone de un solo desarrollador, así que se usa la salida que el mismo
 * ticket deja explícita: un logo SVG se omite del PDF con un aviso, sin
 * romper el documento. PNG/WEBP, en cambio, no necesitan nada nuevo.
 */

export type LogoEmbebiblePdf = { bytes: Uint8Array; formato: 'PNG' | 'WEBP' };

export type ResolucionLogoPdf = {
  logo: LogoEmbebiblePdf | null;
  aviso: string | null;
};

const SIN_LOGO: ResolucionLogoPdf = { logo: null, aviso: null };

export type BrandingParaLogoPdf = {
  logoAsset: { bytes: Uint8Array; mimeType: string } | null;
  logoPngAsset: { bytes: Uint8Array; mimeType: string } | null;
} | null | undefined;

/**
 * Variante PNG del branding (rasterizada en el navegador al publicar): si
 * existe, siempre se prefiere sobre el logo original, porque ya resuelve el
 * caso SVG que `resolverLogoParaPdf` omitiría. Si no existe (branding
 * publicado antes de que existiera esta variante, o logo ya PNG/WEBP sin
 * variante propia), se cae al logo original de siempre.
 */
export function elegirAssetLogoPdf(branding: BrandingParaLogoPdf): { bytes: Uint8Array; mimeType: string } | null {
  return branding?.logoPngAsset ?? branding?.logoAsset ?? null;
}

export function resolverLogoParaPdf(
  asset: { bytes: Uint8Array; mimeType: string } | null | undefined,
): ResolucionLogoPdf {
  if (!asset) return SIN_LOGO;
  if (asset.mimeType === 'image/png') return { logo: { bytes: asset.bytes, formato: 'PNG' }, aviso: null };
  if (asset.mimeType === 'image/webp') return { logo: { bytes: asset.bytes, formato: 'WEBP' }, aviso: null };
  if (asset.mimeType === 'image/svg+xml') {
    return { logo: null, aviso: 'El logo publicado es SVG: jsPDF no lo puede incrustar y se omitio del PDF.' };
  }
  return { logo: null, aviso: null };
}
