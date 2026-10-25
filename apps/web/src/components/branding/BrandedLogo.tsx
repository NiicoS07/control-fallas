"use client";

import Image from "next/image";

/**
 * Logo del tenant puesto sobre el color principal (navbar, vista previa del
 * editor de branding). Si `fondoActivo` está encendido, va sobre un recuadro
 * redondeado del color elegido; si no, directo sobre el fondo, sin el
 * recuadro blanco que tenía antes la vista previa — así no puede divergir
 * de lo que muestra el navbar real.
 */
export type BrandedLogoProps = {
  logoUrl: string | null;
  displayName: string;
  fondoActivo: boolean;
  fondoColor: string;
  /** Clases del logo (tamaño); p.ej. "h-8 w-auto". */
  imageClassName: string;
  /** Clases del contenedor del fallback (inicial del nombre) cuando no hay logo. */
  fallbackClassName: string;
  /** `<img>` plano en vez de `next/image`: necesario para blob: URLs de la vista previa local. */
  plain?: boolean;
};

export function BrandedLogo({
  logoUrl,
  displayName,
  fondoActivo,
  fondoColor,
  imageClassName,
  fallbackClassName,
  plain,
}: BrandedLogoProps) {
  if (!logoUrl) {
    return (
      <span className={fallbackClassName} aria-hidden="true">
        {displayName.charAt(0).toUpperCase()}
      </span>
    );
  }

  const alt = `Logo ${displayName}`;
  const img = plain ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={logoUrl} alt={alt} className={imageClassName} />
  ) : (
    <Image
      src={logoUrl}
      unoptimized // el logo puede ser SVG; el optimizador de next/image no lo acepta
      alt={alt}
      width={512}
      height={512}
      className={imageClassName}
    />
  );

  if (!fondoActivo) return img;

  return (
    <span
      className="inline-flex items-center justify-center rounded-xl p-1.5"
      style={{ backgroundColor: fondoColor }}
    >
      {img}
    </span>
  );
}
