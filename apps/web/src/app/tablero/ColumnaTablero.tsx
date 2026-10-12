"use client";

import { useDroppable } from "@dnd-kit/core";
import { ESTADO_LABEL, ESTADOS_TERMINALES, type EstadoTablero } from "@/lib/tablero/transiciones";

/**
 * Una columna del tablero: la zona donde se suelta una tarjeta.
 *
 * Mientras hay un arrastre en curso, la columna dice si acepta esa tarjeta
 * (borde de marca punteado) o no (se atenúa). El "no" se marca bajando el
 * contraste y no con rojo: en esta interfaz el rojo significa que algo salió
 * mal, y una columna que no corresponde no es un error todavía.
 */
export default function ColumnaTablero({
  estado,
  total,
  mostradas,
  recortada,
  aceptaArrastre,
  hayArrastre,
  children,
}: {
  estado: EstadoTablero;
  total: number;
  mostradas: number;
  recortada: boolean;
  aceptaArrastre: boolean;
  hayArrastre: boolean;
  children: React.ReactNode;
}) {
  const { isOver, setNodeRef } = useDroppable({ id: estado });
  const resaltada = hayArrastre && aceptaArrastre;
  const descartada = hayArrastre && !aceptaArrastre;
  const terminal = ESTADOS_TERMINALES.includes(estado);

  return (
    <section
      ref={setNodeRef}
      aria-label={`${ESTADO_LABEL[estado]} (${total})`}
      className={`flex min-w-[15rem] flex-1 flex-col rounded-xl border bg-gray-50/80 transition-colors dark:bg-zinc-900/50 ${
        resaltada
          ? isOver
            ? "border-dashed border-[var(--brand-primary)] tablero-columna-activa"
            : "border-dashed border-[var(--brand-accent)]/50"
          : "border-gray-200/70 dark:border-zinc-700/50"
      } ${descartada ? "opacity-50" : ""}`}
    >
      <header className="flex items-baseline justify-between gap-2 px-3 pt-3 pb-2">
        <h2 className="text-sm font-semibold text-gray-700 dark:text-gray-200">
          {ESTADO_LABEL[estado]}
        </h2>
        <span className="rounded-full bg-gray-200/70 px-2 py-0.5 text-xs font-medium text-gray-600 dark:bg-zinc-700/60 dark:text-gray-300">
          {total}
        </span>
      </header>

      <div className="flex flex-1 flex-col gap-2 px-2 pb-2">
        {children}
        {mostradas === 0 && (
          <p className="px-1 py-6 text-center text-xs text-gray-400 dark:text-gray-500">
            {hayArrastre && aceptaArrastre ? "Suelta la tarjeta acá" : "Sin tickets"}
          </p>
        )}
        {recortada && (
          <p className="px-1 pt-1 text-center text-[0.7rem] text-gray-400 dark:text-gray-500">
            {/* El recorte sigue el orden de la columna, y las dos columnas no
                se ordenan igual: en las abiertas manda la prioridad, así que
                lo que queda a la vista es lo más urgente, no lo más reciente. */}
            Se muestran los {mostradas} más {terminal ? "recientes" : "urgentes"} de {total}.
          </p>
        )}
      </div>
    </section>
  );
}
