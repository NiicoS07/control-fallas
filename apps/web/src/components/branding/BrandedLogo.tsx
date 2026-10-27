"use client";

import Image from "next/image";
import { logoRadiusPx } from "@control-fallas/shared";

/**
 * Logo del tenant puesto sobre el color principal (navbar, vista previa del
 * editor de branding). Si `fondoActivo` está encendido, va sobre un recuadro
 * redondeado del color elegido, con padding y redondeo ajustables; si no,
 * directo sobre el fondo, sin el recuadro blanco que tenía antes la vista
 * previa — así no puede divergir de lo que muestra el navbar real.
 */
export type BrandedLogoProps = {
  logoUrl: string | null;
  displayName: string;
  fondoActivo: boolean;
  fondoColor: string;
  /** Padding del recuadro del fondo, en px (ticket branding-logo-botones). */
  fondoPadding: number;
  /** Redondeo del recuadro del fondo, 0-100 (ver logoRadiusPx). */
  fondoRadiusPercent: number;
  /** Alto del logo (y lado del fallback), en px: el tamaño ya no es una clase Tailwind fija, varía por institución/superficie. */
  sizePx: number;
  /** Clases extra del logo (p.ej. "object-contain drop-shadow"); el alto ya lo fija `sizePx`. */
  imageClassName?: string;
  /** Clases extra del contenedor del fallback (inicial del nombre) cuando no hay logo; el tamaño ya lo fija `sizePx`. */
  fallbackClassName?: string;
  /** `<img>` plano en vez de `next/image`: necesario para blob: URLs de la vista previa local. */
  plain?: boolean;
};

export function BrandedLogo({
  logoUrl,
  displayName,
  fondoActivo,
  fondoColor,
  fondoPadding,
  fondoRadiusPercent,
  sizePx,
  imageClassName = "",
  fallbackClassName = "",
  plain,
}: BrandedLogoProps) {
  if (!logoUrl) {
    return (
      <span className={fallbackClassName} style={{ height: sizePx, width: sizePx }} aria-hidden="true">
        {displayName.charAt(0).toUpperCase()}
      </span>
    );
  }

  const alt = `Logo ${displayName}`;
  const imageStyle = { height: sizePx, width: "auto" } as const;
  const img = plain ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={logoUrl} alt={alt} className={imageClassName} style={imageStyle} />
  ) : (
    <Image
      src={logoUrl}
      unoptimized // el logo puede ser SVG; el optimizador de next/image no lo acepta
      alt={alt}
      width={512}
      height={512}
      className={imageClassName}
      style={imageStyle}
    />
  );

  if (!fondoActivo) return img;

  return (
    <span
      className="inline-flex items-center justify-center"
      style={{ backgroundColor: fondoColor, padding: fondoPadding, borderRadius: logoRadiusPx(fondoRadiusPercent) }}
    >
      {img}
    </span>
  );
}
