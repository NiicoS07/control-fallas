/**
 * Cliente de navegador para las rutas de plantilla de reporte (RF045).
 * `basePath` es lo único que distingue la vista superadmin
 * (`/api/platform/institutions/{tenantId}/report-templates`) de la vista del
 * admin de la institución (`/api/admin/report-templates`): el resto —
 * cargar, guardar, previsualizar— es idéntico, así que lo usa el mismo
 * componente de edición (`components/reportTemplates/ReportTemplateEditor`).
 */

import { apiFetch, apiJson, RestClientError } from '@/lib/api/client';
import type { OrientacionReportePdf, TipoReportePlantilla } from './tipos';

export { RestClientError };

export type ColumnaDisponible = { key: string; header: string };

export type PlantillaReporte = {
  titulo: string;
  encabezadoTexto: string | null;
  pieTexto: string | null;
  mostrarLogo: boolean;
  columnas: string[];
  orientacion: OrientacionReportePdf;
  version: number;
};

export type PlantillaReporteResponse = {
  tipo: TipoReportePlantilla;
  plantilla: PlantillaReporte | null;
  columnasDisponibles: ColumnaDisponible[];
  tituloPorDefecto: string;
};

export type GuardarPlantillaBody = {
  titulo: string;
  encabezadoTexto: string | null;
  pieTexto: string | null;
  mostrarLogo: boolean;
  columnas: string[];
  orientacion: OrientacionReportePdf;
};

/** Slug de URL del tipo, igual al que resuelve `parseTipoOr404` del servidor. */
export function slugDeTipo(tipo: TipoReportePlantilla): string {
  return tipo === 'TICKETS' ? 'tickets' : 'historial-equipos';
}

export function reportTemplateClient(basePath: string) {
  return {
    load(tipo: TipoReportePlantilla) {
      return apiJson<PlantillaReporteResponse>(`${basePath}/${slugDeTipo(tipo)}`);
    },
    save(tipo: TipoReportePlantilla, body: GuardarPlantillaBody & { expectedTemplateVersion: number | null }) {
      return apiJson<PlantillaReporte>(`${basePath}/${slugDeTipo(tipo)}`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
    },
    async preview(tipo: TipoReportePlantilla, body: GuardarPlantillaBody): Promise<{ blob: Blob; aviso: string | null }> {
      const res = await apiFetch(`${basePath}/${slugDeTipo(tipo)}/preview`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const payload = (await res.json().catch(() => null)) as { error?: string; code?: string } | null;
        throw new RestClientError(payload?.error ?? `HTTP ${res.status}`, res.status, payload?.code);
      }
      return { blob: await res.blob(), aviso: res.headers.get('x-report-template-warning') };
    },
  };
}
