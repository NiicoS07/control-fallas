"use client";

import { useEffect, useState, useCallback } from "react";

interface PaginationProps {
  currentPage: number;
  totalPages: number;
  onPageChange: (page: number) => void;
  itemsPerPage?: number;
  totalItems: number;
  className?: string;
}

/**
 * Componente de paginación reutilizable
 *
 * @example
 * ```tsx
 * const [currentPage, setCurrentPage] = useState(0);
 * const ITEMS_PER_PAGE = 10;
 * const totalPages = Math.ceil(items.length / ITEMS_PER_PAGE);
 * const paginatedItems = items.slice(
 *   currentPage * ITEMS_PER_PAGE,
 *   (currentPage + 1) * ITEMS_PER_PAGE
 * );
 *
 * <Pagination
 *   currentPage={currentPage}
 *   totalPages={totalPages}
 *   onPageChange={setCurrentPage}
 *   totalItems={items.length}
 *   itemsPerPage={ITEMS_PER_PAGE}
 * />
 * ```
 */
export function Pagination({
  currentPage,
  totalPages,
  onPageChange,
  itemsPerPage = 10,
  totalItems,
  className = "",
}: PaginationProps) {
  // Auto-ajustar página si la actual ya no es válida
  useEffect(() => {
    if (totalPages > 0 && currentPage >= totalPages) {
      onPageChange(totalPages - 1);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [totalPages, currentPage]); // Intencionalmente omitimos onPageChange para evitar loops infinitos

  // No mostrar paginación si solo hay una página o menos
  if (totalPages <= 1) {
    return null;
  }

  const startItem = currentPage * itemsPerPage + 1;
  const endItem = Math.min((currentPage + 1) * itemsPerPage, totalItems);

  return (
    <div className={`flex flex-wrap items-center justify-between gap-3 ${className}`}>
      {/* Información de items */}
      <span className="text-sm text-gray-600 dark:text-gray-400">
        Mostrando <span className="font-medium">{startItem}</span> a{" "}
        <span className="font-medium">{endItem}</span> de{" "}
        <span className="font-medium">{totalItems}</span>
      </span>

      {/* Controles de navegación */}
      <div className="flex items-center gap-2 shrink-0">
        <button
          onClick={() => onPageChange(Math.max(0, currentPage - 1))}
          disabled={currentPage === 0}
          className="px-3 py-1.5 text-sm rounded-lg border border-gray-300 dark:border-zinc-600 bg-white dark:bg-zinc-800 text-gray-700 dark:text-gray-200 transition disabled:opacity-50 disabled:cursor-not-allowed hover:bg-gray-50 dark:hover:bg-zinc-700 disabled:hover:bg-white dark:disabled:hover:bg-zinc-800"
          aria-label="Página anterior"
        >
          ←
        </button>

        <span className="text-sm text-gray-600 dark:text-gray-400 px-2 min-w-[80px] text-center">
          Página <span className="font-medium">{currentPage + 1}</span> de{" "}
          <span className="font-medium">{totalPages}</span>
        </span>

        <button
          onClick={() => onPageChange(Math.min(totalPages - 1, currentPage + 1))}
          disabled={currentPage === totalPages - 1}
          className="px-3 py-1.5 text-sm rounded-lg border border-gray-300 dark:border-zinc-600 bg-white dark:bg-zinc-800 text-gray-700 dark:text-gray-200 transition disabled:opacity-50 disabled:cursor-not-allowed hover:bg-gray-50 dark:hover:bg-zinc-700 disabled:hover:bg-white dark:disabled:hover:bg-zinc-800"
          aria-label="Página siguiente"
        >
          →
        </button>
      </div>
    </div>
  );
}

/**
 * Hook personalizado para manejar la paginación
 *
 * @example
 * ```tsx
 * const {
 *   currentPage,
 *   setCurrentPage,
 *   totalPages,
 *   paginatedItems,
 *   resetPage
 * } = usePagination(items, 10);
 *
 * // Resetear a página 0 cuando cambien los filtros
 * useEffect(() => {
 *   resetPage();
 * }, [searchTerm, filters]);
 * ```
 */
export function usePagination<T>(items: T[], itemsPerPage: number = 10) {
  const [currentPage, setCurrentPage] = useState(0);

  const totalPages = Math.ceil(items.length / itemsPerPage);
  const paginatedItems = items.slice(
    currentPage * itemsPerPage,
    (currentPage + 1) * itemsPerPage
  );

  // Usar useCallback para evitar que resetPage se recree en cada render
  // Esto previene loops infinitos cuando resetPage está en dependencias de useEffect
  const resetPage = useCallback(() => setCurrentPage(0), []);

  return {
    currentPage,
    setCurrentPage,
    totalPages,
    paginatedItems,
    resetPage,
    itemsPerPage,
    totalItems: items.length,
  };
}
