"use client";

import { Suspense } from "react";
import { Loader2 } from "lucide-react";
import TableroPageContent from "./TableroPageContent";

/**
 * El tablero (RF041), con dos vistas (opción B): "Reportes" y "Mantenciones
 * programadas" (`TableroPageContent`, según `?vista=`), para admin y soporte.
 *
 * Los filtros viven en la query string, y `useSearchParams` obliga a tener el
 * contenido dentro de un `Suspense`.
 */
export default function TableroPage() {
  return (
    <Suspense
      fallback={
        <div className="flex items-center justify-center py-16">
          <Loader2 className="h-6 w-6 animate-spin text-gray-400 dark:text-gray-500" />
        </div>
      }
    >
      <TableroPageContent />
    </Suspense>
  );
}
