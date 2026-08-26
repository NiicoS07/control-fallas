-- Ticket 00: shared-database tenant foundation.
-- Existing development rows are assigned to tenant_default. The defaults remain
-- temporarily so pre-tenancy handlers keep compiling until REST wiring lands.

-- CreateTable
CREATE TABLE "Tenant" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "nombre" TEXT NOT NULL,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Tenant_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Tenant_slug_key" ON "Tenant"("slug");

-- Seed the compatibility tenant before tenantId defaults/backfill are applied.
INSERT INTO "Tenant" ("id", "slug", "nombre", "activo", "createdAt", "updatedAt")
VALUES ('tenant_default', 'inacap', 'INACAP', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);

-- DropForeignKey
ALTER TABLE "Laboratorio" DROP CONSTRAINT "Laboratorio_pisoId_fkey";

-- DropForeignKey
ALTER TABLE "Aula" DROP CONSTRAINT "Aula_pisoId_fkey";

-- DropForeignKey
ALTER TABLE "MarcaTipo" DROP CONSTRAINT "MarcaTipo_marcaId_fkey";

-- DropForeignKey
ALTER TABLE "MarcaTipo" DROP CONSTRAINT "MarcaTipo_tipoId_fkey";

-- DropForeignKey
ALTER TABLE "Modelo" DROP CONSTRAINT "Modelo_marcaId_fkey";

-- DropForeignKey
ALTER TABLE "Modelo" DROP CONSTRAINT "Modelo_tipoId_fkey";

-- DropForeignKey
ALTER TABLE "Equipo" DROP CONSTRAINT "Equipo_tipoId_fkey";

-- DropForeignKey
ALTER TABLE "Equipo" DROP CONSTRAINT "Equipo_marcaId_fkey";

-- DropForeignKey
ALTER TABLE "Equipo" DROP CONSTRAINT "Equipo_modeloId_fkey";

-- DropForeignKey
ALTER TABLE "Equipo" DROP CONSTRAINT "Equipo_laboratorioId_fkey";

-- DropForeignKey
ALTER TABLE "Equipo" DROP CONSTRAINT "Equipo_aulaId_fkey";

-- DropForeignKey
ALTER TABLE "Equipo" DROP CONSTRAINT "Equipo_credencialDocenteId_fkey";

-- DropForeignKey
ALTER TABLE "Equipo" DROP CONSTRAINT "Equipo_loteId_fkey";

-- DropForeignKey
ALTER TABLE "HistorialEquipo" DROP CONSTRAINT "HistorialEquipo_equipoId_fkey";

-- DropForeignKey
ALTER TABLE "TicketEquipoItem" DROP CONSTRAINT "TicketEquipoItem_ticketId_fkey";

-- DropForeignKey
ALTER TABLE "TicketEquipoItem" DROP CONSTRAINT "TicketEquipoItem_equipoId_fkey";

-- DropForeignKey
ALTER TABLE "TicketEquipoItem" DROP CONSTRAINT "TicketEquipoItem_tipoFallaId_fkey";

-- DropForeignKey
ALTER TABLE "ComentarioTicket" DROP CONSTRAINT "ComentarioTicket_ticketId_fkey";

-- DropForeignKey
ALTER TABLE "TicketReapertura" DROP CONSTRAINT "TicketReapertura_ticketId_fkey";

-- DropIndex
DROP INDEX "Usuario_rut_key";

-- DropIndex
DROP INDEX "Usuario_rol_idx";

-- DropIndex
DROP INDEX "Usuario_rut_idx";

-- DropIndex
DROP INDEX "CredencialDocente_activo_idx";

-- DropIndex
DROP INDEX "TipoEquipo_nombre_key";

-- DropIndex
DROP INDEX "TipoEquipo_slug_key";

-- DropIndex
DROP INDEX "Marca_nombre_key";

-- DropIndex
DROP INDEX "MarcaTipo_marcaId_tipoId_key";

-- DropIndex
DROP INDEX "Modelo_nombre_marcaId_tipoId_key";

-- DropIndex
DROP INDEX "LoteRegistro_etiqueta_key";

-- DropIndex
DROP INDEX "Equipo_codigoQR_key";

-- DropIndex
DROP INDEX "Equipo_tipoId_idx";

-- DropIndex
DROP INDEX "Equipo_marcaId_idx";

-- DropIndex
DROP INDEX "Equipo_modeloId_idx";

-- DropIndex
DROP INDEX "Equipo_laboratorioId_idx";

-- DropIndex
DROP INDEX "Equipo_aulaId_idx";

-- DropIndex
DROP INDEX "Equipo_qrImpreso_idx";

-- DropIndex
DROP INDEX "Equipo_credencialDocenteId_idx";

-- DropIndex
DROP INDEX "Equipo_estadoOperativo_idx";

-- DropIndex
DROP INDEX "Equipo_estadoTecnico_idx";

-- DropIndex
DROP INDEX "HistorialEquipo_equipoId_idx";

-- DropIndex
DROP INDEX "HistorialEquipo_fecha_idx";

-- DropIndex
DROP INDEX "TipoFalla_nombre_key";

-- DropIndex
DROP INDEX "TipoFalla_activo_idx";

-- DropIndex
DROP INDEX "Ticket_estado_idx";

-- DropIndex
DROP INDEX "Ticket_reportadoPor_idx";

-- DropIndex
DROP INDEX "Ticket_asignadoA_idx";

-- DropIndex
DROP INDEX "Ticket_fechaReporte_idx";

-- DropIndex
DROP INDEX "Ticket_laboratorioId_idx";

-- DropIndex
DROP INDEX "Ticket_aulaId_idx";

-- DropIndex
DROP INDEX "TicketEquipoItem_ticketId_idx";

-- DropIndex
DROP INDEX "TicketEquipoItem_equipoId_idx";

-- DropIndex
DROP INDEX "TicketEquipoItem_estado_idx";

-- DropIndex
DROP INDEX "ComentarioTicket_ticketId_idx";

-- DropIndex
DROP INDEX "ComentarioTicket_autorId_idx";

-- DropIndex
DROP INDEX "ComentarioTicket_createdAt_idx";

-- DropIndex
DROP INDEX "TicketReapertura_ticketId_idx";

-- DropIndex
DROP INDEX "TicketReapertura_fechaReapertura_idx";

-- DropIndex
DROP INDEX "AuditLog_accion_idx";

-- DropIndex
DROP INDEX "AuditLog_entidad_idx";

-- DropIndex
DROP INDEX "AuditLog_usuarioId_idx";

-- DropIndex
DROP INDEX "AuditLog_createdAt_idx";

-- DropIndex
DROP INDEX "AuditLog_entidad_entidadId_idx";

-- AlterTable
ALTER TABLE "Usuario" ADD COLUMN     "tenantId" TEXT DEFAULT 'tenant_default';

-- AlterTable
ALTER TABLE "CredencialDocente" ADD COLUMN     "tenantId" TEXT NOT NULL DEFAULT 'tenant_default';

-- AlterTable
ALTER TABLE "Piso" ADD COLUMN     "tenantId" TEXT NOT NULL DEFAULT 'tenant_default';

-- AlterTable
ALTER TABLE "Laboratorio" ADD COLUMN     "tenantId" TEXT NOT NULL DEFAULT 'tenant_default';

-- AlterTable
ALTER TABLE "Aula" ADD COLUMN     "tenantId" TEXT NOT NULL DEFAULT 'tenant_default';

-- AlterTable
ALTER TABLE "TipoEquipo" ADD COLUMN     "tenantId" TEXT NOT NULL DEFAULT 'tenant_default';

-- AlterTable
ALTER TABLE "Marca" ADD COLUMN     "tenantId" TEXT NOT NULL DEFAULT 'tenant_default';

-- AlterTable
ALTER TABLE "MarcaTipo" ADD COLUMN     "tenantId" TEXT NOT NULL DEFAULT 'tenant_default';

-- AlterTable
ALTER TABLE "Modelo" ADD COLUMN     "tenantId" TEXT NOT NULL DEFAULT 'tenant_default';

-- AlterTable
ALTER TABLE "LoteRegistro" ADD COLUMN     "tenantId" TEXT NOT NULL DEFAULT 'tenant_default';

-- AlterTable
ALTER TABLE "Equipo" ADD COLUMN     "tenantId" TEXT NOT NULL DEFAULT 'tenant_default';

-- AlterTable
ALTER TABLE "HistorialEquipo" ADD COLUMN     "tenantId" TEXT NOT NULL DEFAULT 'tenant_default';

-- AlterTable
ALTER TABLE "TipoFalla" ADD COLUMN     "tenantId" TEXT NOT NULL DEFAULT 'tenant_default';

-- AlterTable
ALTER TABLE "Ticket" ADD COLUMN     "tenantId" TEXT NOT NULL DEFAULT 'tenant_default';

-- AlterTable
ALTER TABLE "TicketEquipoItem" ADD COLUMN     "tenantId" TEXT NOT NULL DEFAULT 'tenant_default';

-- AlterTable
ALTER TABLE "ComentarioTicket" ADD COLUMN     "tenantId" TEXT NOT NULL DEFAULT 'tenant_default';

-- AlterTable
ALTER TABLE "TicketReapertura" ADD COLUMN     "tenantId" TEXT NOT NULL DEFAULT 'tenant_default';

-- AlterTable
ALTER TABLE "AuditLog" ADD COLUMN     "tenantId" TEXT NOT NULL DEFAULT 'tenant_default';

-- CreateIndex
CREATE INDEX "Usuario_tenantId_rol_idx" ON "Usuario"("tenantId", "rol");

-- CreateIndex
CREATE UNIQUE INDEX "Usuario_tenantId_rut_key" ON "Usuario"("tenantId", "rut");

-- CreateIndex
CREATE UNIQUE INDEX "Usuario_tenantId_id_key" ON "Usuario"("tenantId", "id");

-- CreateIndex
CREATE INDEX "CredencialDocente_tenantId_activo_idx" ON "CredencialDocente"("tenantId", "activo");

-- CreateIndex
CREATE UNIQUE INDEX "CredencialDocente_tenantId_id_key" ON "CredencialDocente"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Piso_tenantId_id_key" ON "Piso"("tenantId", "id");

-- CreateIndex
CREATE INDEX "Laboratorio_tenantId_pisoId_idx" ON "Laboratorio"("tenantId", "pisoId");

-- CreateIndex
CREATE UNIQUE INDEX "Laboratorio_tenantId_id_key" ON "Laboratorio"("tenantId", "id");

-- CreateIndex
CREATE INDEX "Aula_tenantId_pisoId_idx" ON "Aula"("tenantId", "pisoId");

-- CreateIndex
CREATE UNIQUE INDEX "Aula_tenantId_id_key" ON "Aula"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "TipoEquipo_tenantId_id_key" ON "TipoEquipo"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "TipoEquipo_tenantId_nombre_key" ON "TipoEquipo"("tenantId", "nombre");

-- CreateIndex
CREATE UNIQUE INDEX "TipoEquipo_tenantId_slug_key" ON "TipoEquipo"("tenantId", "slug");

-- CreateIndex
CREATE UNIQUE INDEX "Marca_tenantId_id_key" ON "Marca"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Marca_tenantId_nombre_key" ON "Marca"("tenantId", "nombre");

-- CreateIndex
CREATE INDEX "MarcaTipo_tenantId_tipoId_idx" ON "MarcaTipo"("tenantId", "tipoId");

-- CreateIndex
CREATE UNIQUE INDEX "MarcaTipo_tenantId_id_key" ON "MarcaTipo"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "MarcaTipo_tenantId_marcaId_tipoId_key" ON "MarcaTipo"("tenantId", "marcaId", "tipoId");

-- CreateIndex
CREATE INDEX "Modelo_tenantId_marcaId_idx" ON "Modelo"("tenantId", "marcaId");

-- CreateIndex
CREATE INDEX "Modelo_tenantId_tipoId_idx" ON "Modelo"("tenantId", "tipoId");

-- CreateIndex
CREATE UNIQUE INDEX "Modelo_tenantId_id_key" ON "Modelo"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Modelo_tenantId_nombre_marcaId_tipoId_key" ON "Modelo"("tenantId", "nombre", "marcaId", "tipoId");

-- CreateIndex
CREATE UNIQUE INDEX "LoteRegistro_tenantId_id_key" ON "LoteRegistro"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "LoteRegistro_tenantId_etiqueta_key" ON "LoteRegistro"("tenantId", "etiqueta");

-- CreateIndex
CREATE INDEX "Equipo_tenantId_tipoId_idx" ON "Equipo"("tenantId", "tipoId");

-- CreateIndex
CREATE INDEX "Equipo_tenantId_marcaId_idx" ON "Equipo"("tenantId", "marcaId");

-- CreateIndex
CREATE INDEX "Equipo_tenantId_modeloId_idx" ON "Equipo"("tenantId", "modeloId");

-- CreateIndex
CREATE INDEX "Equipo_tenantId_laboratorioId_idx" ON "Equipo"("tenantId", "laboratorioId");

-- CreateIndex
CREATE INDEX "Equipo_tenantId_aulaId_idx" ON "Equipo"("tenantId", "aulaId");

-- CreateIndex
CREATE INDEX "Equipo_tenantId_qrImpreso_idx" ON "Equipo"("tenantId", "qrImpreso");

-- CreateIndex
CREATE INDEX "Equipo_tenantId_credencialDocenteId_idx" ON "Equipo"("tenantId", "credencialDocenteId");

-- CreateIndex
CREATE INDEX "Equipo_tenantId_estadoOperativo_idx" ON "Equipo"("tenantId", "estadoOperativo");

-- CreateIndex
CREATE INDEX "Equipo_tenantId_estadoTecnico_idx" ON "Equipo"("tenantId", "estadoTecnico");

-- CreateIndex
CREATE INDEX "Equipo_tenantId_loteId_idx" ON "Equipo"("tenantId", "loteId");

-- CreateIndex
CREATE UNIQUE INDEX "Equipo_tenantId_id_key" ON "Equipo"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Equipo_tenantId_codigoQR_key" ON "Equipo"("tenantId", "codigoQR");

-- CreateIndex
CREATE INDEX "HistorialEquipo_tenantId_equipoId_idx" ON "HistorialEquipo"("tenantId", "equipoId");

-- CreateIndex
CREATE INDEX "HistorialEquipo_tenantId_fecha_idx" ON "HistorialEquipo"("tenantId", "fecha");

-- CreateIndex
CREATE UNIQUE INDEX "HistorialEquipo_tenantId_id_key" ON "HistorialEquipo"("tenantId", "id");

-- CreateIndex
CREATE INDEX "TipoFalla_tenantId_activo_idx" ON "TipoFalla"("tenantId", "activo");

-- CreateIndex
CREATE UNIQUE INDEX "TipoFalla_tenantId_id_key" ON "TipoFalla"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "TipoFalla_tenantId_nombre_key" ON "TipoFalla"("tenantId", "nombre");

-- CreateIndex
CREATE INDEX "Ticket_tenantId_estado_idx" ON "Ticket"("tenantId", "estado");

-- CreateIndex
CREATE INDEX "Ticket_tenantId_reportadoPor_idx" ON "Ticket"("tenantId", "reportadoPor");

-- CreateIndex
CREATE INDEX "Ticket_tenantId_asignadoA_idx" ON "Ticket"("tenantId", "asignadoA");

-- CreateIndex
CREATE INDEX "Ticket_tenantId_fechaReporte_idx" ON "Ticket"("tenantId", "fechaReporte");

-- CreateIndex
CREATE INDEX "Ticket_tenantId_laboratorioId_idx" ON "Ticket"("tenantId", "laboratorioId");

-- CreateIndex
CREATE INDEX "Ticket_tenantId_aulaId_idx" ON "Ticket"("tenantId", "aulaId");

-- CreateIndex
CREATE UNIQUE INDEX "Ticket_tenantId_id_key" ON "Ticket"("tenantId", "id");

-- CreateIndex
CREATE INDEX "TicketEquipoItem_tenantId_ticketId_idx" ON "TicketEquipoItem"("tenantId", "ticketId");

-- CreateIndex
CREATE INDEX "TicketEquipoItem_tenantId_equipoId_idx" ON "TicketEquipoItem"("tenantId", "equipoId");

-- CreateIndex
CREATE INDEX "TicketEquipoItem_tenantId_tipoFallaId_idx" ON "TicketEquipoItem"("tenantId", "tipoFallaId");

-- CreateIndex
CREATE INDEX "TicketEquipoItem_tenantId_estado_idx" ON "TicketEquipoItem"("tenantId", "estado");

-- CreateIndex
CREATE UNIQUE INDEX "TicketEquipoItem_tenantId_id_key" ON "TicketEquipoItem"("tenantId", "id");

-- CreateIndex
CREATE INDEX "ComentarioTicket_tenantId_ticketId_idx" ON "ComentarioTicket"("tenantId", "ticketId");

-- CreateIndex
CREATE INDEX "ComentarioTicket_tenantId_autorId_idx" ON "ComentarioTicket"("tenantId", "autorId");

-- CreateIndex
CREATE INDEX "ComentarioTicket_tenantId_createdAt_idx" ON "ComentarioTicket"("tenantId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "ComentarioTicket_tenantId_id_key" ON "ComentarioTicket"("tenantId", "id");

-- CreateIndex
CREATE INDEX "TicketReapertura_tenantId_ticketId_idx" ON "TicketReapertura"("tenantId", "ticketId");

-- CreateIndex
CREATE INDEX "TicketReapertura_tenantId_fechaReapertura_idx" ON "TicketReapertura"("tenantId", "fechaReapertura");

-- CreateIndex
CREATE UNIQUE INDEX "TicketReapertura_tenantId_id_key" ON "TicketReapertura"("tenantId", "id");

-- CreateIndex
CREATE INDEX "AuditLog_tenantId_accion_idx" ON "AuditLog"("tenantId", "accion");

-- CreateIndex
CREATE INDEX "AuditLog_tenantId_entidad_idx" ON "AuditLog"("tenantId", "entidad");

-- CreateIndex
CREATE INDEX "AuditLog_tenantId_usuarioId_idx" ON "AuditLog"("tenantId", "usuarioId");

-- CreateIndex
CREATE INDEX "AuditLog_tenantId_createdAt_idx" ON "AuditLog"("tenantId", "createdAt");

-- CreateIndex
CREATE INDEX "AuditLog_tenantId_entidad_entidadId_idx" ON "AuditLog"("tenantId", "entidad", "entidadId");

-- CreateIndex
CREATE UNIQUE INDEX "AuditLog_tenantId_id_key" ON "AuditLog"("tenantId", "id");

-- Enforce the SUPERADMIN/nullability invariant at the database boundary.
ALTER TABLE "Usuario"
ADD CONSTRAINT "Usuario_superadmin_tenant_check"
CHECK ((rol = 'SUPERADMIN' AND "tenantId" IS NULL) OR (rol <> 'SUPERADMIN' AND "tenantId" IS NOT NULL));

-- PostgreSQL UNIQUE permits repeated NULL in compound indexes, so platform RUTs
-- need their own partial uniqueness rule.
CREATE UNIQUE INDEX "Usuario_rut_superadmin_key"
ON "Usuario"("rut")
WHERE "tenantId" IS NULL;

-- AddForeignKey
ALTER TABLE "Usuario" ADD CONSTRAINT "Usuario_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CredencialDocente" ADD CONSTRAINT "CredencialDocente_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Piso" ADD CONSTRAINT "Piso_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Laboratorio" ADD CONSTRAINT "Laboratorio_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Laboratorio" ADD CONSTRAINT "Laboratorio_tenantId_pisoId_fkey" FOREIGN KEY ("tenantId", "pisoId") REFERENCES "Piso"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Aula" ADD CONSTRAINT "Aula_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Aula" ADD CONSTRAINT "Aula_tenantId_pisoId_fkey" FOREIGN KEY ("tenantId", "pisoId") REFERENCES "Piso"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TipoEquipo" ADD CONSTRAINT "TipoEquipo_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Marca" ADD CONSTRAINT "Marca_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarcaTipo" ADD CONSTRAINT "MarcaTipo_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarcaTipo" ADD CONSTRAINT "MarcaTipo_tenantId_marcaId_fkey" FOREIGN KEY ("tenantId", "marcaId") REFERENCES "Marca"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarcaTipo" ADD CONSTRAINT "MarcaTipo_tenantId_tipoId_fkey" FOREIGN KEY ("tenantId", "tipoId") REFERENCES "TipoEquipo"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Modelo" ADD CONSTRAINT "Modelo_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Modelo" ADD CONSTRAINT "Modelo_tenantId_marcaId_fkey" FOREIGN KEY ("tenantId", "marcaId") REFERENCES "Marca"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Modelo" ADD CONSTRAINT "Modelo_tenantId_tipoId_fkey" FOREIGN KEY ("tenantId", "tipoId") REFERENCES "TipoEquipo"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LoteRegistro" ADD CONSTRAINT "LoteRegistro_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Equipo" ADD CONSTRAINT "Equipo_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Equipo" ADD CONSTRAINT "Equipo_tenantId_tipoId_fkey" FOREIGN KEY ("tenantId", "tipoId") REFERENCES "TipoEquipo"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Equipo" ADD CONSTRAINT "Equipo_tenantId_marcaId_fkey" FOREIGN KEY ("tenantId", "marcaId") REFERENCES "Marca"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Equipo" ADD CONSTRAINT "Equipo_tenantId_modeloId_fkey" FOREIGN KEY ("tenantId", "modeloId") REFERENCES "Modelo"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Equipo" ADD CONSTRAINT "Equipo_tenantId_laboratorioId_fkey" FOREIGN KEY ("tenantId", "laboratorioId") REFERENCES "Laboratorio"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Equipo" ADD CONSTRAINT "Equipo_tenantId_aulaId_fkey" FOREIGN KEY ("tenantId", "aulaId") REFERENCES "Aula"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Equipo" ADD CONSTRAINT "Equipo_tenantId_credencialDocenteId_fkey" FOREIGN KEY ("tenantId", "credencialDocenteId") REFERENCES "CredencialDocente"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Equipo" ADD CONSTRAINT "Equipo_tenantId_loteId_fkey" FOREIGN KEY ("tenantId", "loteId") REFERENCES "LoteRegistro"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HistorialEquipo" ADD CONSTRAINT "HistorialEquipo_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HistorialEquipo" ADD CONSTRAINT "HistorialEquipo_tenantId_equipoId_fkey" FOREIGN KEY ("tenantId", "equipoId") REFERENCES "Equipo"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TipoFalla" ADD CONSTRAINT "TipoFalla_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Ticket" ADD CONSTRAINT "Ticket_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TicketEquipoItem" ADD CONSTRAINT "TicketEquipoItem_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TicketEquipoItem" ADD CONSTRAINT "TicketEquipoItem_tenantId_ticketId_fkey" FOREIGN KEY ("tenantId", "ticketId") REFERENCES "Ticket"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TicketEquipoItem" ADD CONSTRAINT "TicketEquipoItem_tenantId_equipoId_fkey" FOREIGN KEY ("tenantId", "equipoId") REFERENCES "Equipo"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TicketEquipoItem" ADD CONSTRAINT "TicketEquipoItem_tenantId_tipoFallaId_fkey" FOREIGN KEY ("tenantId", "tipoFallaId") REFERENCES "TipoFalla"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ComentarioTicket" ADD CONSTRAINT "ComentarioTicket_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ComentarioTicket" ADD CONSTRAINT "ComentarioTicket_tenantId_ticketId_fkey" FOREIGN KEY ("tenantId", "ticketId") REFERENCES "Ticket"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TicketReapertura" ADD CONSTRAINT "TicketReapertura_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TicketReapertura" ADD CONSTRAINT "TicketReapertura_tenantId_ticketId_fkey" FOREIGN KEY ("tenantId", "ticketId") REFERENCES "Ticket"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
