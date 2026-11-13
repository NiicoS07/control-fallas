"use client";
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { ChevronRight, Home } from 'lucide-react';
import { resolverBreadcrumb } from '@/lib/navegacion/rutas';
import { useBreadcrumbLabel } from './BreadcrumbsContext';

export default function Breadcrumbs({ tenant = false }: { tenant?: boolean }) {
  const pathname = usePathname();
  const params = useSearchParams();
  const dynamicLabel = useBreadcrumbLabel();
  if (!pathname || pathname.startsWith('/auth')) return null;
  const items = resolverBreadcrumb(pathname, params);
  if (!items.length || pathname === '/inicio') return null;
  if (dynamicLabel && items[items.length - 1]) items[items.length - 1].etiqueta = dynamicLabel;
  const compact = items.length > 3;
  const visible = compact ? [...items.slice(0, 1), ...items.slice(-2)] : items;
  return <nav aria-label="Migas de pan" className={`sticky ${tenant ? "top-16 mt-16" : "top-0"} z-20 h-10 border-b border-gray-200/80 bg-white/95 text-gray-600 backdrop-blur dark:border-zinc-700/80 dark:bg-zinc-900/95 dark:text-gray-300`}>
    <div className="mx-auto flex h-full max-w-screen-xl items-center px-4 sm:px-6">
      <ol className="flex min-w-0 items-center gap-1.5 text-sm">
        <li className="shrink-0"><Link href="/inicio" aria-label="Inicio" title="Inicio" className="rounded px-1 py-1 hover:text-[var(--brand-accent)]"><Home aria-hidden="true" className="h-4 w-4" /></Link></li>
        {visible.filter((_, index) => !(index === 0 && items[0]?.etiqueta === 'Inicio')).map((item, index) => <li key={`${item.etiqueta}-${index}`} className="flex min-w-0 items-center gap-1.5">
          <ChevronRight aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-gray-400" />
          {compact && index === 1 ? <span className="shrink-0 text-gray-400" aria-label="Tramos anteriores">…</span> : item.href ? <Link href={item.href} title={item.etiqueta} className="max-w-40 truncate hover:text-[var(--brand-accent)]">{item.etiqueta}</Link> : <span aria-current={item.actual ? 'page' : undefined} title={item.etiqueta} className={`max-w-48 truncate ${item.actual ? 'font-semibold text-gray-900 dark:text-white' : 'text-gray-400 dark:text-gray-500'}`}>{item.etiqueta}</span>}
        </li>)}
      </ol>
    </div>
  </nav>;
}
