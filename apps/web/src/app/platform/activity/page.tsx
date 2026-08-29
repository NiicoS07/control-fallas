'use client';

import { Suspense } from 'react';
import ActivityBrowser from '../_lib/ActivityBrowser';

export default function PlatformActivityPage() {
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold text-slate-900">Actividad de plataforma</h1>
      <Suspense fallback={<p className="text-sm text-slate-500">Cargando actividad…</p>}>
        <ActivityBrowser />
      </Suspense>
    </div>
  );
}
