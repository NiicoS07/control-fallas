import React from 'react';

/** Símbolo de Control de Fallas (kit de marca en apps/web/public/brand). */
export default function ControlFallasSymbol({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 120 120" className={className} role="img" aria-label="Control de Fallas">
      <rect width="120" height="120" rx="28" fill="#1D3A6B" />
      <rect x="20" y="22" width="66" height="34" rx="17" fill="#FFFFFF" />
      <rect x="34" y="64" width="66" height="34" rx="17" fill="#9CC3F5" />
    </svg>
  );
}
