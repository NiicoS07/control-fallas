"use client";

import Link from "next/link";
import { useSession, signOut } from "next-auth/react";

export default function PlatformLayout({ children }: { children: React.ReactNode }) {
  const { data: session } = useSession();

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-screen-xl items-center justify-between px-4 py-3 sm:px-6">
          <Link href="/platform" className="text-lg font-semibold tracking-tight">
            Plataforma · Instituciones
          </Link>
          <div className="flex items-center gap-4 text-sm text-slate-600">
            <span>{session?.user?.email ?? ""}</span>
            <button
              type="button"
              onClick={() => signOut({ callbackUrl: "/auth/login" })}
              className="rounded-md border border-slate-300 px-3 py-1.5 hover:bg-slate-100"
            >
              Cerrar sesión
            </button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-screen-xl px-4 py-6 sm:px-6">{children}</main>
    </div>
  );
}
