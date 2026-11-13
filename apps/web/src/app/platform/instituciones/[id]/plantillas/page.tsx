'use client';

import { useMemo, useState } from 'react';
import { useParams } from 'next/navigation';
import ReportTemplateEditor from '@/components/reportTemplates/ReportTemplateEditor';
import { reportTemplateClient } from '@/lib/reportTemplates/client';
import type { TipoReportePlantilla } from '@/lib/reportTemplates/tipos';
import SwitchSegmentado from '@/components/ui/SwitchSegmentado';

const REPORTES: { tipo: TipoReportePlantilla; label: string }[] = [
  { tipo: 'TICKETS', label: 'Tickets' },
  { tipo: 'HISTORIAL_EQUIPOS', label: 'Historial de equipos' },
];

export default function InstitucionPlantillasPage() {
  const { id } = useParams<{ id: string }>();
  const [tipo, setTipo] = useState<TipoReportePlantilla>('TICKETS');
  const client = useMemo(() => reportTemplateClient(`/api/platform/institutions/${id}/report-templates`), [id]);

  return (
    <div className="space-y-4">
      <SwitchSegmentado
        etiqueta="Tipo de plantilla"
        valor={tipo}
        onChange={setTipo}
        tamano="compacto"
        opciones={REPORTES.map(({ tipo: valor, label }) => ({ valor, etiqueta: label }))}
      />
      <ReportTemplateEditor
        key={tipo}
        tipo={tipo}
        tipoLabel={REPORTES.find((r) => r.tipo === tipo)!.label}
        client={client}
        claseBotonPrimario="bg-[var(--cf-boton)] hover:brightness-110"
      />
    </div>
  );
}
