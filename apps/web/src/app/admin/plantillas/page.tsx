'use client';

import { useMemo, useState } from 'react';
import ReportTemplateEditor from '@/components/reportTemplates/ReportTemplateEditor';
import { reportTemplateClient } from '@/lib/reportTemplates/client';
import type { TipoReportePlantilla } from '@/lib/reportTemplates/tipos';
import SwitchSegmentado from '@/components/ui/SwitchSegmentado';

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
        claseBotonPrimario="bg-[var(--theme-button-primary-bg)] hover:bg-[var(--theme-button-primary-hover-bg)]"
      />
    </div>
  );
}
