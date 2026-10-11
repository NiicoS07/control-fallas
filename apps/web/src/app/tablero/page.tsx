"use client";

import { Suspense } from "react";
import { Loader2 } from "lucide-react";
import TableroReportes from "./TableroReportes";

/**
 * Vista del tablero de reportes (RF041), para admin y soporte.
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
      <TableroReportes />
    </Suspense>
  );
}
