import { esTicketCerrado } from "@/lib/tickets/estados";
import { ESTADO_LABEL, type EstadoTablero } from "@/lib/tablero/columnas";

/**
 * Una columna del tablero: solo lectura. Las tarjetas no se mueven entre
 * columnas; el estado avanza por el proceso normal (la app móvil).
 */
export default function ColumnaTablero({
  estado,
  total,
  mostradas,
  recortada,
  tipoFiltro,
  children,
}: {
  estado: EstadoTablero;
  total: number;
  mostradas: number;
  recortada: boolean;
  tipoFiltro?: string;
  children: React.ReactNode;
}) {
  const terminal = esTicketCerrado(estado);
  const tituloEstado = estado === "REPARADO" && tipoFiltro === "SOLICITUD"
    ? "Completado"
    : ESTADO_LABEL[estado];

  return (
    <section
      aria-label={`${tituloEstado} (${total})`}
      className="flex min-w-[15rem] flex-1 flex-col rounded-xl border border-gray-200/70 bg-gray-50/80 dark:border-zinc-700/50 dark:bg-zinc-900/50"
    >
      <header className="flex items-baseline justify-between gap-2 px-3 pt-3 pb-2">
        <h2 className="text-sm font-semibold text-gray-700 dark:text-gray-200">
          {tituloEstado}
        </h2>
        <span className="rounded-full bg-gray-200/70 px-2 py-0.5 text-xs font-medium text-gray-600 dark:bg-zinc-700/60 dark:text-gray-300">
          {total}
        </span>
      </header>

      <div className="flex flex-1 flex-col gap-2 px-2 pb-2">
        {children}
        {mostradas === 0 && (
          <p className="px-1 py-6 text-center text-xs text-gray-400 dark:text-gray-500">
            Sin tickets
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
