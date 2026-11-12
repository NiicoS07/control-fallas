'use client';

import { Suspense } from 'react';
import { useParams } from 'next/navigation';
import ActivityBrowser from '../../../_lib/ActivityBrowser';
import { SkeletonTable } from '@/components/ui/Skeleton';

export default function InstitucionActividadPage() {
  const params = useParams<{ id: string }>();
  return (
    <Suspense fallback={<SkeletonTable rows={7} columns={5} />}>
      <ActivityBrowser fixedTenantId={params.id} />
    </Suspense>
  );
}
