'use client';

import { Suspense } from 'react';
import ActivityBrowser from '../_lib/ActivityBrowser';

export default function PlatformActivityPage() {
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold text-[var(--cf-tinta)]">Actividad de plataforma</h1>
      <Suspense fallback={<p className="text-sm text-[var(--cf-gris-texto)]">Cargando actividad…</p>}>
        <ActivityBrowser />
      </Suspense>
    </div>
  );
}
