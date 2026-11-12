'use client';

import { useTenantId } from '@/hooks/useRealtimeLabs';
import MailTemplatesEditor from '@/app/components/mail-templates/MailTemplatesEditor';
import { SkeletonForm } from '@/components/ui/Skeleton';

export default function PlantillasCorreoPage() {
  const tenantId = useTenantId();

  return (
    <div className="p-6 lg:pl-4 space-y-6">
      <h1 className="text-2xl font-semibold">Plantillas de correo</h1>
      {tenantId
        ? <MailTemplatesEditor tenantId={tenantId} />
        : <SkeletonForm fields={4} />}
    </div>
  );
}
