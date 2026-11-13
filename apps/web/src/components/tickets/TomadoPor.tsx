import { inicialesTomadoPor } from "@/lib/tickets/tomado-por";

export default function TomadoPor({ nombre, compacto = false, ocultarSinTomar = false }: { nombre?: string | null; compacto?: boolean; ocultarSinTomar?: boolean }) {
  const limpio = nombre?.trim();
  if (!limpio && ocultarSinTomar) return null;
  const etiqueta = limpio || "Sin tomar";
  return <span aria-label={limpio ? `Tomado por ${limpio}` : "Sin tomar"} className={`inline-flex min-w-0 items-center gap-1.5 ${compacto ? "text-[11px]" : "text-sm"}`}>
    <span aria-hidden="true" className={`flex shrink-0 items-center justify-center rounded-full bg-[var(--brand-primary)] font-semibold text-white ${compacto ? "h-5 w-5 text-[9px]" : "h-7 w-7 text-[10px]"}`}>{limpio ? inicialesTomadoPor(limpio) : "—"}</span>
    <span className={`truncate ${limpio ? "text-gray-700 dark:text-gray-200" : "text-gray-400 dark:text-gray-500"}`}>{etiqueta}</span>
  </span>;
}
