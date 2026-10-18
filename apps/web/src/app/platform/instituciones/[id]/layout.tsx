'use client';

import Link from 'next/link';
import { usePathname, useParams } from 'next/navigation';

const TABS = [
  { href: '', label: 'Resumen' },
  { href: '/branding', label: 'Branding' },
  { href: '/transiciones', label: 'Transiciones' },
  { href: '/administradores', label: 'Administradores' },
  { href: '/cuotas', label: 'Cuotas' },
  { href: '/actividad', label: 'Actividad' },
  { href: '/plantillas', label: 'Plantillas' },
  { href: '/correos', label: 'Correos' },
];

/**
 * Tabbed shell for a single institution's ficha. Kept intentionally thin:
 * each tab owns its own data fetching. Resumen/Branding/Transiciones are
 * placeholders here — they belong to a parallel ticket — while
 * Administradores/Cuotas/Actividad are fully implemented.
 */
export default function InstitucionLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const params = useParams<{ id: string }>();
  const base = `/platform/instituciones/${params.id}`;

  return (
    <div className="space-y-4">
      <nav className="flex flex-wrap gap-1 border-b border-[var(--cf-borde)]">
        {TABS.map((tab) => {
          const href = `${base}${tab.href}`;
          const active = pathname === href || (tab.href === '' && pathname === base);
          return (
            <Link
              key={tab.href}
              href={href}
              className={`px-3 py-2 text-sm font-medium rounded-t-md border-b-2 transition-colors ${
                active
                  ? 'border-[var(--cf-boton)] text-[var(--cf-boton)]'
                  : 'border-transparent text-[var(--cf-gris-texto)] hover:text-[var(--cf-tinta)]'
              }`}
            >
              {tab.label}
            </Link>
          );
        })}
      </nav>
      <div>{children}</div>
    </div>
  );
}
