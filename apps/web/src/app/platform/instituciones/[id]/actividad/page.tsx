'use client';

import { Suspense } from 'react';
import { useParams } from 'next/navigation';
import ActivityBrowser from '../../../_lib/ActivityBrowser';

export default function InstitucionActividadPage() {
  const params = useParams<{ id: string }>();
  return (
    <Suspense fallback={<p className="text-sm text-[var(--cf-gris-texto)]">Cargando actividad…</p>}>
      <ActivityBrowser fixedTenantId={params.id} />
    </Suspense>
  );
}
