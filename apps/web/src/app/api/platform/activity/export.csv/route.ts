import { NextRequest, NextResponse } from 'next/server';
import { jsonError, toApiError } from '@/lib/api/rest';
import { authenticateRequest } from '@/lib/auth/session';
import { requireSuperadmin } from '@/lib/auth/superadmin';
import { iteratePlatformActivity, parseActivityFilters, type ActivityRow } from '@/lib/platform/activity';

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

/**
 * Standard CSV-injection mitigation: a cell whose value starts with
 * `=`, `+`, `-` or `@` gets a leading apostrophe so spreadsheet apps treat it
 * as text, never a formula. Applied to every cell, including snapshot JSON,
 * before RFC4180 quoting.
 */
function sanitizeCell(raw: string): string {
  const value = /^[=+\-@]/.test(raw) ? `'${raw}` : raw;
  if (/["\n,]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

function summarizeSnapshot(value: unknown): string {
  if (value === null || value === undefined) return '';
  try {
    return JSON.stringify(value);
  } catch {
    return '';
  }
}

function rowToCsv(row: ActivityRow): string {
  const cells = [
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
  ];
  return cells.map((cell) => sanitizeCell(String(cell))).join(',');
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

    const lines: string[] = [CSV_HEADER.join(',')];
    for await (const row of iteratePlatformActivity(filters)) {
      lines.push(rowToCsv(row));
    }
    const csv = `${lines.join('\r\n')}\r\n`;

    return new NextResponse(csv, {
      status: 200,
      headers: {
        'content-type': 'text/csv; charset=utf-8',
        'content-disposition': 'attachment; filename="actividad-plataforma.csv"',
      },
    });
  } catch (error) {
    return jsonError(toApiError(error));
  }
}
