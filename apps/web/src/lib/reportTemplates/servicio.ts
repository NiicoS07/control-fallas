/**
 * CRUD de `TenantReportTemplate` (RF045), compartido por las dos rutas que
 * pueden tocarlo: la de superadmin (`platform/institutions/[id]`) y la del
 * admin de la institución sobre su propio tenant. La ruta resuelve quién es
 * el tenant; este módulo no decide permisos.
 */

import { Prisma, type TenantReportTemplate } from "@prisma/client";
import { ApiError } from "@/lib/api/rest";
import type { CommandContext } from "@/lib/api/idempotency";
import type { AuthenticatedPrincipal } from "@/lib/auth/session";
import {
  COLUMNAS_HISTORIAL_EQUIPOS,
  COLUMNAS_TICKETS,
  columnasPorClaves,
  type ExportColumn,
  type HistorialEquipoExport,
  type TicketExport,
} from "@/lib/export/columns";
import { autorNombre } from "@/lib/api/maintenance-command";
import type { PlantillaInput } from "./validacion";
import type { TipoReportePlantilla } from "./tipos";

export function obtenerPlantilla(
  tx: Prisma.TransactionClient,
  tenantId: string,
  tipo: TipoReportePlantilla,
): Promise<TenantReportTemplate | null> {
  return tx.tenantReportTemplate.findUnique({
    where: { tenantId_tipo: { tenantId, tipo } },
  });
}

export type GuardarPlantillaInput = PlantillaInput & {
  tenantId: string;
  tipo: TipoReportePlantilla;
  expectedVersion: number | null;
  principal: AuthenticatedPrincipal;
};

/**
 * Publica la plantilla con CAS por versión, igual que `publishBranding`: si
 * `expectedVersion` no coincide con la versión actual (`null` cuando no existe
 * fila todavía), 409 antes de escribir nada.
 */
export async function guardarPlantilla(
  tx: Prisma.TransactionClient,
  context: CommandContext,
  input: GuardarPlantillaInput,
): Promise<TenantReportTemplate> {
  const existing = await obtenerPlantilla(tx, input.tenantId, input.tipo);
  const currentVersion = existing?.version ?? null;
  if (input.expectedVersion !== currentVersion) {
    throw new ApiError(
      409,
      "REPORT_TEMPLATE_VERSION_CONFLICT",
      "La plantilla cambio desde la lectura",
      { currentVersion },
    );
  }

  const data = {
    titulo: input.titulo,
    encabezadoTexto: input.encabezadoTexto,
    pieTexto: input.pieTexto,
    mostrarLogo: input.mostrarLogo,
    columnas: input.columnas,
    orientacion: input.orientacion,
  };

  const saved = await tx.tenantReportTemplate.upsert({
    where: { tenantId_tipo: { tenantId: input.tenantId, tipo: input.tipo } },
    create: { tenantId: input.tenantId, tipo: input.tipo, ...data, version: 1 },
    update: { ...data, version: { increment: 1 } },
  });

  await tx.auditLog.create({
    data: {
      tenantId: input.tenantId,
      accion: existing ? "ACTUALIZAR" : "CREAR",
      entidad: "TenantReportTemplate",
      entidadId: input.tipo,
      usuarioId: input.principal.kind === "USER" ? input.principal.id : null,
      usuarioNombre: await autorNombre(tx, input.principal),
      usuarioTipo:
        input.principal.kind === "USER"
          ? input.principal.role
          : "DESKTOP_CREDENTIAL",
      descripcion: `Plantilla de reporte ${input.tipo} ${existing ? "editada" : "creada"}`,
      metadata: {
        commandId: context.commandId,
        antes: existing
          ? {
              titulo: existing.titulo,
              encabezadoTexto: existing.encabezadoTexto,
              pieTexto: existing.pieTexto,
              mostrarLogo: existing.mostrarLogo,
              columnas: existing.columnas,
              orientacion: existing.orientacion,
              version: existing.version,
            }
          : null,
        despues: { ...data, version: saved.version },
      },
    },
  });

  return saved;
}

/**
 * Columnas efectivas para exportar: las de la plantilla, filtradas y en su
 * orden, o la lista completa por defecto cuando el tenant no tiene plantilla
 * para ese tipo — el comportamiento sin cambios que pide el criterio de
 * aceptación.
 */
export function columnasEfectivasTickets(
  plantilla: Pick<TenantReportTemplate, "columnas"> | null,
  tipo?: "FALLA" | "SOLICITUD",
): ExportColumn<TicketExport>[] {
  const configuradas = plantilla
    ? columnasPorClaves(COLUMNAS_TICKETS, plantilla.columnas)
    : [...COLUMNAS_TICKETS];
  return tipo === "SOLICITUD"
    ? configuradas.filter((columna) => columna.key !== "prioridad")
    : configuradas;
}

export function columnasEfectivasHistorialEquipos(
  plantilla: Pick<TenantReportTemplate, "columnas"> | null,
): ExportColumn<HistorialEquipoExport>[] {
  if (!plantilla) return [...COLUMNAS_HISTORIAL_EQUIPOS];
  return columnasPorClaves(COLUMNAS_HISTORIAL_EQUIPOS, plantilla.columnas);
}
