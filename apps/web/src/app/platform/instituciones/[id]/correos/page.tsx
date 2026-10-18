'use client';

import { useParams } from 'next/navigation';
import MailTemplatesEditor from '@/app/components/mail-templates/MailTemplatesEditor';

export default function CorreosPage() {
  const params = useParams<{ id: string }>();
  return <MailTemplatesEditor tenantId={params.id} />;
}
