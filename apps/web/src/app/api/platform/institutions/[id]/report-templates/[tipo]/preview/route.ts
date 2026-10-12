import { NextRequest } from 'next/server';
import { jsonError, toApiError } from '@/lib/api/rest';
import { authenticateRequest } from '@/lib/auth/session';
import { requireSuperadmin } from '@/lib/auth/superadmin';
import { handlePreviewPlantilla, parseTipoOr404 } from '@/lib/reportTemplates/http';

export const dynamic = 'force-dynamic';

// POST /api/platform/institutions/[id]/report-templates/[tipo]/preview - PDF de muestra con el borrador (RF045)
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string; tipo: string }> }) {
  try {
    const principal = await authenticateRequest(req);
    requireSuperadmin(principal);
    const { id: tenantId, tipo: tipoRaw } = await params;
    const tipo = parseTipoOr404(tipoRaw);
    return handlePreviewPlantilla(req, tenantId, tipo);
  } catch (error) {
    return jsonError(toApiError(error));
  }
}
