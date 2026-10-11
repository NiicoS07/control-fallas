import { NextRequest, NextResponse } from 'next/server';
import { jsonError, toApiError } from '@/lib/api/rest';
import { authenticateRequest } from '@/lib/auth/session';
import { requireSuperadmin } from '@/lib/auth/superadmin';
import { iteratePlatformActivity, parseActivityFilters, type ActivityRow } from '@/lib/platform/activity';
import { csvRow, CSV_CONTENT_TYPE } from '@/lib/export/csv';

/**
 * Este export mantiene `,` como separador y sale sin BOM: es el formato que ya
 * consumen los clientes de plataforma. El escape, en cambio, es el compartido
 * de `lib/export/csv.ts` (mitigación de inyección de fórmulas incluida), así
 * que no vuelve a divergir del de los reportes por institución (RF047).
 */
const CSV_DELIMITER_PLATAFORMA = ',';

const CSV_HEADER = [
  'fecha',
  'institucion',
  'institucionSlug',
  'actorNombre',
  'actorEmail',
  'accion',
  'entidad',
  'entidadId',
  'resultado',
  'motivo',
  'antes',
  'despues',
];

function summarizeSnapshot(value: unknown): string {
  if (value === null || value === undefined) return '';
  try {
    return JSON.stringify(value);
  } catch {
    return '';
  }
}

function rowToCells(row: ActivityRow): string[] {
  return [
    row.createdAt,
    row.tenantNombre ?? '',
    row.tenantSlug ?? '',
    row.actorName,
    row.actorEmail,
    row.action,
    row.entityType,
    row.entityId,
    'CONFIRMADO',
    row.reason ?? '',
    summarizeSnapshot(row.beforeSnapshot),
    summarizeSnapshot(row.afterSnapshot),
  ].map((cell) => String(cell));
}

/**
 * `GET /api/platform/activity/export.csv` — same filters/authorization as
 * the JSON listing (both go through `queryPlatformActivity`, factored in
 * lib/platform/activity.ts so the two handlers never diverge). Streams only
 * the allowlisted fields PlatformAuditLog already exposes: no tokens,
 * hashes, IPs or logo bytes ever reach a snapshot column, so nothing extra
 * needs to be stripped here.
 */
export async function GET(request: NextRequest) {
  try {
    const principal = await authenticateRequest(request);
    requireSuperadmin(principal);

    const { searchParams } = new URL(request.url);
    const filters = parseActivityFilters(searchParams);

    // Cada fila se escapa y se arma en el momento: acumular las celdas para
    // unirlas después duplicaría el pico de memoria de un export sin filtros.
    const lines: string[] = [csvRow(CSV_HEADER, CSV_DELIMITER_PLATAFORMA)];
    for await (const row of iteratePlatformActivity(filters)) {
      lines.push(csvRow(rowToCells(row), CSV_DELIMITER_PLATAFORMA));
    }
    const csv = `${lines.join('\r\n')}\r\n`;

    return new NextResponse(csv, {
      status: 200,
      headers: {
        'content-type': CSV_CONTENT_TYPE,
        'content-disposition': 'attachment; filename="actividad-plataforma.csv"',
      },
    });
  } catch (error) {
    return jsonError(toApiError(error));
  }
}
