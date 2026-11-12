'use client';

import { Suspense } from 'react';
import ActivityBrowser from '../_lib/ActivityBrowser';
import { SkeletonTable } from '@/components/ui/Skeleton';

export default function PlatformActivityPage() {
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold text-[var(--cf-tinta)]">Actividad de plataforma</h1>
      <Suspense fallback={<SkeletonTable rows={7} columns={5} />}>
        <ActivityBrowser />
      </Suspense>
    </div>
  );
}
