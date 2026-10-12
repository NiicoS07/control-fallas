import { NextRequest } from 'next/server';
import { jsonError, toApiError } from '@/lib/api/rest';
import { authorize, requireTenant } from '@/lib/auth/authorize';
import { authenticateRequest } from '@/lib/auth/session';
import { handlePreviewPlantilla, parseTipoOr404 } from '@/lib/reportTemplates/http';

export const dynamic = 'force-dynamic';

// POST /api/admin/report-templates/[tipo]/preview - PDF de muestra con el borrador (RF045)
export async function POST(req: NextRequest, { params }: { params: Promise<{ tipo: string }> }) {
  try {
    const principal = await authenticateRequest(req);
    const tenantId = requireTenant(principal);
    authorize(principal, 'ADMIN', { tenantId });
    const { tipo: tipoRaw } = await params;
    const tipo = parseTipoOr404(tipoRaw);
    return handlePreviewPlantilla(req, tenantId, tipo);
  } catch (error) {
    return jsonError(toApiError(error));
  }
}
