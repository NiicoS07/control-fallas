import { NextRequest } from 'next/server';
import { jsonError, toApiError } from '@/lib/api/rest';
import { authenticateRequest } from '@/lib/auth/session';
import { requireSuperadmin } from '@/lib/auth/superadmin';
import { handleGetPlantilla, handlePutPlantilla, parseTipoOr404 } from '@/lib/reportTemplates/http';

export const dynamic = 'force-dynamic';

// GET /api/platform/institutions/[id]/report-templates/[tipo] - Plantilla de reporte (RF045), vista superadmin
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string; tipo: string }> }) {
  try {
    const principal = await authenticateRequest(req);
    requireSuperadmin(principal);
    const { id: tenantId, tipo: tipoRaw } = await params;
    const tipo = parseTipoOr404(tipoRaw);
    return handleGetPlantilla(tenantId, tipo);
  } catch (error) {
    return jsonError(toApiError(error));
  }
}

// PUT /api/platform/institutions/[id]/report-templates/[tipo] - Publica la plantilla del tenant indicado
export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string; tipo: string }> }) {
  try {
    const principal = await authenticateRequest(req);
    requireSuperadmin(principal); // lanza si no es superadmin; el `principal` completo sigue siendo el actor
    const { id: tenantId, tipo: tipoRaw } = await params;
    const tipo = parseTipoOr404(tipoRaw);
    return handlePutPlantilla(req, principal, tenantId, tipo);
  } catch (error) {
    return jsonError(toApiError(error));
  }
}
