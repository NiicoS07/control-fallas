import {
  COLUMNAS_MANTENCION_TERMINALES,
  COLUMNA_MANTENCION_LABEL,
  type ColumnaMantencion,
} from "@/lib/tablero/columnas-mantenciones";

/**
 * Una columna del tablero de mantenciones programadas: solo lectura, igual
 * que `ColumnaTablero`. Las tarjetas cambian de columna solas cuando soporte
 * la toma, la deja, marca equipos o la cierra/cancela — nunca por arrastre.
 */
export default function ColumnaMantencionBoard({
  columna,
  total,
  mostradas,
  recortada,
  children,
}: {
  columna: ColumnaMantencion;
  total: number;
  mostradas: number;
  recortada: boolean;
  children: React.ReactNode;
}) {
  const terminal = COLUMNAS_MANTENCION_TERMINALES.includes(columna);

  return (
    <section
      aria-label={`${COLUMNA_MANTENCION_LABEL[columna]} (${total})`}
      className="flex min-w-[15rem] flex-1 flex-col rounded-xl border border-gray-200/70 bg-gray-50/80 dark:border-zinc-700/50 dark:bg-zinc-900/50"
    >
      <header className="flex items-baseline justify-between gap-2 px-3 pt-3 pb-2">
        <h2 className="text-sm font-semibold text-gray-700 dark:text-gray-200">
          {COLUMNA_MANTENCION_LABEL[columna]}
        </h2>
        <span className="rounded-full bg-gray-200/70 px-2 py-0.5 text-xs font-medium text-gray-600 dark:bg-zinc-700/60 dark:text-gray-300">
          {total}
        </span>
      </header>

      <div className="flex flex-1 flex-col gap-2 px-2 pb-2">
        {children}
        {mostradas === 0 && (
          <p className="px-1 py-6 text-center text-xs text-gray-400 dark:text-gray-500">
            Sin mantenciones
          </p>
        )}
        {recortada && (
          <p className="px-1 pt-1 text-center text-[0.7rem] text-gray-400 dark:text-gray-500">
            {/* Las abiertas se recortan dejando lo más antiguo (lo que lleva más
                tiempo esperando); las terminales, lo más reciente. */}
            Se muestran las {mostradas} más {terminal ? "recientes" : "antiguas"} de {total}.
          </p>
        )}
      </div>
    </section>
  );
}
