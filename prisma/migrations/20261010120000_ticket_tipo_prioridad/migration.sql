-- RF039 + RF043: tipo de reporte (Falla/Mantención) y prioridad del ticket.
-- Migración puramente aditiva: todas las columnas nuevas llevan default, así que
-- una base con datos queda consistente sin tocar las filas existentes y las
-- versiones anteriores de la app siguen funcionando.

-- CreateEnum
CREATE TYPE "TipoReporte" AS ENUM ('FALLA', 'MANTENCION');

-- CreateEnum
CREATE TYPE "PrioridadTicket" AS ENUM ('BAJA', 'MEDIA', 'ALTA');

-- AlterTable: los tickets que ya existen son fallas de prioridad media.
ALTER TABLE "Ticket" ADD COLUMN "tipo" "TipoReporte" NOT NULL DEFAULT 'FALLA';
ALTER TABLE "Ticket" ADD COLUMN "prioridad" "PrioridadTicket" NOT NULL DEFAULT 'MEDIA';

-- AlterTable: a qué tipo de reporte aplica cada entrada del catálogo.
ALTER TABLE "TipoFalla" ADD COLUMN "tipoReporte" "TipoReporte" NOT NULL DEFAULT 'FALLA';

-- RF018: mouse y teclado pasan a Mantención en todos los tenants que ya tengan
-- el catálogo base sembrado.
UPDATE "TipoFalla" SET "tipoReporte" = 'MANTENCION' WHERE "nombre" IN ('Mouse', 'Teclado');

-- CreateIndex
CREATE INDEX "Ticket_tenantId_tipo_idx" ON "Ticket"("tenantId", "tipo");
CREATE INDEX "Ticket_tenantId_prioridad_idx" ON "Ticket"("tenantId", "prioridad");
CREATE INDEX "TipoFalla_tenantId_tipoReporte_idx" ON "TipoFalla"("tenantId", "tipoReporte");
