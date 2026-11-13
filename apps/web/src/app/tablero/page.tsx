"use client";

import { Suspense } from "react";
import { Skeleton, SkeletonBoard } from "@/components/ui/Skeleton";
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
        <main className="mx-auto max-w-7xl space-y-5 p-4 sm:p-6" aria-busy="true" aria-label="Cargando tablero…">
          <div className="flex gap-3"><Skeleton className="h-10 w-32" /><Skeleton className="h-10 w-32" /></div>
          <Skeleton className="h-12 w-full" />
          <SkeletonBoard columns={5} cards={3} />
        </main>
      }
    >
      <TableroPageContent />
    </Suspense>
  );
}
