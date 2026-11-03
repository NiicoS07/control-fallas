-- Solicitudes de instalación o cambio: `TipoReporte` gana SOLICITUD y cada
-- equipo de la solicitud lleva su propio resultado. Puramente aditiva: todas
-- las columnas nuevas son opcionales o traen default, así que una base con
-- datos queda consistente sin tocar ninguna fila existente (los tickets que
-- ya estaban siguen siendo FALLA o MANTENCION, con `resultado` en NULL).
--
-- `prisma migrate diff` también propone soltar
-- "EventDelivery_pushDeviceId_status_idx" y el default de
-- "PushDevice"."appVersion": es deriva previa entre el schema y las
-- migraciones ya versionadas, ajena a este ticket, y se deja fuera a
-- propósito (igual que hizo 20261011120000_registro_mantenciones).

-- CreateEnum
CREATE TYPE "ResultadoSolicitud" AS ENUM ('PENDIENTE', 'APLICADO', 'CON_FALLA', 'OMITIDO');

-- AlterEnum: el valor nuevo no se usa en esta misma transacción, así que
-- Postgres lo admite dentro del bloque que abre `migrate deploy`.
ALTER TYPE "TipoReporte" ADD VALUE 'SOLICITUD';

-- AlterTable
ALTER TABLE "Ticket" ADD COLUMN     "alcanceEspacioCompleto" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "categoriaMantencionId" INTEGER,
ADD COLUMN     "cerradoConExcepciones" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "solicitudItemOrigenId" INTEGER;

-- AlterTable
ALTER TABLE "TicketEquipoItem" ADD COLUMN     "detalle" TEXT,
ADD COLUMN     "resultado" "ResultadoSolicitud";

-- CreateIndex
CREATE INDEX "Ticket_tenantId_categoriaMantencionId_idx" ON "Ticket"("tenantId", "categoriaMantencionId");

-- CreateIndex
CREATE INDEX "Ticket_tenantId_solicitudItemOrigenId_idx" ON "Ticket"("tenantId", "solicitudItemOrigenId");

-- CreateIndex
CREATE INDEX "TicketEquipoItem_tenantId_resultado_idx" ON "TicketEquipoItem"("tenantId", "resultado");

-- AddForeignKey: RESTRICT y no SET NULL porque la FK es compuesta y arrastra
-- "tenantId", que es NOT NULL: un SET NULL intentaría anularlo también y
-- Postgres rechazaría el borrado con un error crudo. Con RESTRICT el único
-- camino que borra items (ticket.edit) comprueba antes si el item tiene una
-- falla derivada y responde 409 en vez de reventar.
ALTER TABLE "Ticket" ADD CONSTRAINT "Ticket_tenantId_categoriaMantencionId_fkey" FOREIGN KEY ("tenantId", "categoriaMantencionId") REFERENCES "CategoriaMantencion"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Ticket" ADD CONSTRAINT "Ticket_tenantId_solicitudItemOrigenId_fkey" FOREIGN KEY ("tenantId", "solicitudItemOrigenId") REFERENCES "TicketEquipoItem"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
