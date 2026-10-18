'use client';

import { useMemo, useState } from 'react';
import { useParams } from 'next/navigation';
import ReportTemplateEditor from '@/components/reportTemplates/ReportTemplateEditor';
import { reportTemplateClient } from '@/lib/reportTemplates/client';
import type { TipoReportePlantilla } from '@/lib/reportTemplates/tipos';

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
      <div className="flex gap-1">
        {REPORTES.map((reporte) => (
          <button
            key={reporte.tipo}
            type="button"
            onClick={() => setTipo(reporte.tipo)}
            className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
              tipo === reporte.tipo
                ? 'bg-[var(--cf-boton)] text-white'
                : 'bg-[var(--cf-fondo)] text-[var(--cf-gris-texto)] hover:text-[var(--cf-tinta)]'
            }`}
          >
            {reporte.label}
          </button>
        ))}
      </div>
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
