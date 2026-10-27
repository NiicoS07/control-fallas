'use client';

import { useMemo, useState } from 'react';
import ReportTemplateEditor from '@/components/reportTemplates/ReportTemplateEditor';
import { reportTemplateClient } from '@/lib/reportTemplates/client';
import type { TipoReportePlantilla } from '@/lib/reportTemplates/tipos';

const REPORTES: { tipo: TipoReportePlantilla; label: string }[] = [
  { tipo: 'TICKETS', label: 'Tickets' },
  { tipo: 'HISTORIAL_EQUIPOS', label: 'Historial de equipos' },
];

export default function AdminPlantillasPage() {
  const [tipo, setTipo] = useState<TipoReportePlantilla>('TICKETS');
  const client = useMemo(() => reportTemplateClient('/api/admin/report-templates'), []);

  return (
    <div className="space-y-4">
      <header>
        <h1 className="text-xl font-semibold">Plantillas de reportes</h1>
        <p className="text-sm text-gray-600">
          Define el título, el encabezado, el pie y las columnas que se muestran al exportar tickets o historial de equipos a PDF, Excel o CSV.
        </p>
      </header>

      <div className="flex gap-1">
        {REPORTES.map((reporte) => (
          <button
            key={reporte.tipo}
            type="button"
            onClick={() => setTipo(reporte.tipo)}
            className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
              tipo === reporte.tipo
                ? 'bg-[var(--brand-primary)] text-white'
                : 'bg-gray-100 text-gray-600 hover:text-gray-900'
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
        claseBotonPrimario="bg-[var(--theme-button-primary-bg)] hover:bg-[var(--theme-button-primary-hover-bg)]"
      />
    </div>
  );
}
