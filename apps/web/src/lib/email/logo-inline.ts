export type LogoCorreoDecision =
  | { tipo: "cid"; cid: string; assetId: string }
  | { tipo: "url"; src: string };

function esHostPrivado(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host === "::1" ||
    host.startsWith("fc") ||
    host.startsWith("fd") ||
    host.startsWith("fe80:")
  )
    return true;
  const parts = host.split(".").map(Number);
  if (
    parts.length !== 4 ||
    parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)
  )
    return false;
  return (
    parts[0] === 10 ||
    parts[0] === 127 ||
    parts[0] === 0 ||
    (parts[0] === 192 && parts[1] === 168) ||
    (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) ||
    (parts[0] === 169 && parts[1] === 254)
  );
}

export function resolverLogoParaCorreo(
  url: string | null,
): LogoCorreoDecision | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    if (
      (parsed.protocol !== "http:" && parsed.protocol !== "https:") ||
      !esHostPrivado(parsed.hostname)
    ) {
      return { tipo: "url", src: parsed.toString() };
    }
    const match = parsed.pathname.match(
      /\/api\/public\/branding-assets\/([^/]+)\/?$/,
    );
    return match
      ? {
          tipo: "cid",
          cid: `branding-${match[1]}@control-fallas`,
          assetId: match[1],
        }
      : null;
  } catch {
    return null;
  }
}

/** Reads the exact published asset used by the public branding endpoint. */
export async function obtenerAdjuntoLogo(assetId: string) {
  const { prisma } = await import("@/lib/prisma");
  const asset = await prisma.tenantBrandingAsset.findUnique({
    where: { id: assetId },
    select: { bytes: true, mimeType: true },
  });
  if (
    !asset ||
    !["image/png", "image/webp", "image/svg+xml"].includes(asset.mimeType)
  )
    return null;
  return {
    filename: `branding-${assetId}`,
    content: Buffer.from(asset.bytes),
    contentType: asset.mimeType,
  };
}
