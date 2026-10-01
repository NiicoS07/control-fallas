"use client";

import { useState } from "react";
import { ICONOS_TIPOS_MAP, ICONOS_TIPOS_LABELS, type IconoTipoKey } from "@/lib/iconos-tipos";
import { Check, Loader2 } from "lucide-react";

interface IconSelectorProps {
  selected: string;
  onSelect: (iconKey: string) => void;
  loading?: boolean;
}

export function IconSelector({ selected, onSelect, loading }: IconSelectorProps) {
  const [hoveredIcon, setHoveredIcon] = useState<string | null>(null);

  return (
    <div className="space-y-3">
      <div className="text-sm font-medium text-gray-700">Selecciona un icono</div>

      <div className="grid grid-cols-6 gap-2 max-h-64 overflow-y-auto p-2 border rounded-lg bg-gray-50">
        {(Object.keys(ICONOS_TIPOS_MAP) as IconoTipoKey[]).map((iconKey) => {
          const IconComponent = ICONOS_TIPOS_MAP[iconKey];
          const isSelected = selected === iconKey;

          return (
            <button
              key={iconKey}
              type="button"
              onClick={() => !loading && onSelect(iconKey)}
              onMouseEnter={() => setHoveredIcon(iconKey)}
              onMouseLeave={() => setHoveredIcon(null)}
              disabled={loading}
              className={`
                relative p-3 rounded-lg border-2 transition-all
                hover:bg-white hover:shadow-md disabled:cursor-not-allowed disabled:opacity-50
                ${isSelected
                  ? "border-[var(--brand-primary)] bg-[var(--brand-primary)]/10"
                  : "border-gray-200 bg-white"
                }
              `}
              title={ICONOS_TIPOS_LABELS[iconKey]}
            >
              {loading && isSelected ? (
                <Loader2 className="w-6 h-6 mx-auto text-[var(--brand-primary)] animate-spin" />
              ) : (
                <IconComponent
                  className={`w-6 h-6 mx-auto ${isSelected ? "text-[var(--brand-primary)]" : "text-gray-700"}`}
                />
              )}
              {isSelected && !loading && (
                <div className="absolute -top-1 -right-1 bg-[var(--brand-primary)] rounded-full p-0.5">
                  <Check className="w-3 h-3 text-white" />
                </div>
              )}
            </button>
          );
        })}
      </div>

      {/* Altura fija para evitar parpadeos cuando cambia el texto */}
      <div className="text-xs text-center text-gray-600 h-5 flex items-center justify-center">
        {hoveredIcon && ICONOS_TIPOS_LABELS[hoveredIcon as IconoTipoKey]}
      </div>
    </div>
  );
}
