import { NextRequest } from 'next/server';
import { jsonError, toApiError } from '@/lib/api/rest';
import { authorize, requireTenant } from '@/lib/auth/authorize';
import { authenticateRequest } from '@/lib/auth/session';
import { handleGetPlantilla, handlePutPlantilla, parseTipoOr404 } from '@/lib/reportTemplates/http';

export const dynamic = 'force-dynamic';

// GET /api/admin/report-templates/[tipo] - Plantilla de reporte (RF045) del propio tenant
export async function GET(req: NextRequest, { params }: { params: Promise<{ tipo: string }> }) {
  try {
    const principal = await authenticateRequest(req);
    const tenantId = requireTenant(principal);
    authorize(principal, 'ADMIN', { tenantId });
    const { tipo: tipoRaw } = await params;
    const tipo = parseTipoOr404(tipoRaw);
    return handleGetPlantilla(tenantId, tipo);
  } catch (error) {
    return jsonError(toApiError(error));
  }
}

// PUT /api/admin/report-templates/[tipo] - Publica la plantilla del propio tenant
export async function PUT(req: NextRequest, { params }: { params: Promise<{ tipo: string }> }) {
  try {
    const principal = await authenticateRequest(req);
    const tenantId = requireTenant(principal);
    authorize(principal, 'ADMIN', { tenantId });
    const { tipo: tipoRaw } = await params;
    const tipo = parseTipoOr404(tipoRaw);
    return handlePutPlantilla(req, principal, tenantId, tipo);
  } catch (error) {
    return jsonError(toApiError(error));
  }
}
