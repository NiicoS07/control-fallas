"use client";

import { useState } from "react";
import { ICONOS_TIPOS_MAP, ICONOS_TIPOS_LABELS, type IconoTipoKey } from "@/lib/iconos-tipos";
import { Check } from "lucide-react";

interface IconSelectorProps {
  selected: string;
  onSelect: (iconKey: string) => void;
}

export function IconSelector({ selected, onSelect }: IconSelectorProps) {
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
              onClick={() => onSelect(iconKey)}
              onMouseEnter={() => setHoveredIcon(iconKey)}
              onMouseLeave={() => setHoveredIcon(null)}
              className={`
                relative p-3 rounded-lg border-2 transition-all
                hover:bg-white hover:shadow-md
                ${isSelected
                  ? "border-red-500 bg-red-50"
                  : "border-gray-200 bg-white"
                }
              `}
              title={ICONOS_TIPOS_LABELS[iconKey]}
            >
              <IconComponent
                className={`w-6 h-6 mx-auto ${isSelected ? "text-red-600" : "text-gray-700"}`}
              />
              {isSelected && (
                <div className="absolute -top-1 -right-1 bg-red-600 rounded-full p-0.5">
                  <Check className="w-3 h-3 text-white" />
                </div>
              )}
            </button>
          );
        })}
      </div>

      {hoveredIcon && (
        <div className="text-xs text-center text-gray-600 h-5">
          {ICONOS_TIPOS_LABELS[hoveredIcon as IconoTipoKey]}
        </div>
      )}
    </div>
  );
}
