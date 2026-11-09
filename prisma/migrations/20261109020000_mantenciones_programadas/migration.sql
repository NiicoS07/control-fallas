BEGIN;
-- Respaldo exacto por id y tenant: no se renombra ni se elimina catálogo del usuario.
CREATE TABLE mantencion_programada_tipos_backup AS
  SELECT "tenantId", id, "tipoReporte" FROM "TipoFalla" WHERE nombre IN ('Mouse', 'Teclado');
ALTER TABLE mantencion_programada_tipos_backup ADD PRIMARY KEY ("tenantId", id);
UPDATE "TipoFalla" SET "tipoReporte" = 'FALLA' WHERE nombre IN ('Mouse', 'Teclado');

ALTER TABLE "Ticket"
  ADD COLUMN "mantencionProgramada" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN periodo TEXT,
  ADD COLUMN "solicitudOrigenTenantId" TEXT,
  ADD COLUMN "solicitudOrigenId" INTEGER;
ALTER TABLE "Ticket" ADD CONSTRAINT "Ticket_programada_check" CHECK (
  NOT "mantencionProgramada" OR (tipo = 'MANTENCION' AND "laboratorioId" IS NOT NULL
    AND "aulaId" IS NULL AND "categoriaMantencionId" IS NOT NULL
    AND periodo IS NOT NULL AND length(trim(periodo)) > 0 AND "asignadoA" IS NULL));
ALTER TABLE "Ticket" ADD CONSTRAINT "Ticket_origen_tenant_check" CHECK (
  ("solicitudOrigenId" IS NULL AND "solicitudOrigenTenantId" IS NULL) OR
  ("solicitudOrigenId" IS NOT NULL AND "solicitudOrigenTenantId" IS NOT NULL AND "solicitudOrigenTenantId" = "tenantId"));
ALTER TABLE "Ticket" ADD CONSTRAINT "Ticket_solicitudOrigenTenantId_solicitudOrigenId_fkey"
  FOREIGN KEY ("solicitudOrigenTenantId", "solicitudOrigenId") REFERENCES "Ticket"("tenantId", id)
  ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "Ticket_tenantId_mantencionProgramada_estado_idx" ON "Ticket"("tenantId", "mantencionProgramada", estado);
CREATE INDEX "Ticket_solicitudOrigenTenantId_solicitudOrigenId_idx" ON "Ticket"("solicitudOrigenTenantId", "solicitudOrigenId");
ALTER TABLE "TicketEquipoItem" ADD COLUMN "resultadoPorId" TEXT, ADD COLUMN "resultadoPorNombre" TEXT;
CREATE TABLE "MantencionAsignacion" (
  "tenantId" TEXT NOT NULL,
  "ticketId" INTEGER NOT NULL,
  "usuarioId" TEXT NOT NULL,
  nombre TEXT NOT NULL,
  fecha TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("tenantId", "ticketId", "usuarioId"),
  FOREIGN KEY ("tenantId") REFERENCES "Tenant"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("tenantId", "ticketId") REFERENCES "Ticket"("tenantId", id) ON DELETE CASCADE ON UPDATE CASCADE,
  FOREIGN KEY ("tenantId", "usuarioId") REFERENCES "Usuario"("tenantId", id) ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "MantencionAsignacion_tenantId_usuarioId_idx" ON "MantencionAsignacion"("tenantId", "usuarioId");
CREATE FUNCTION mantencion_asignacion_validate() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "Ticket" WHERE "tenantId" = NEW."tenantId" AND id = NEW."ticketId" AND "mantencionProgramada") THEN
    RAISE EXCEPTION 'Las asignaciones multiples son exclusivas de mantenciones programadas';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER mantencion_asignacion_validate BEFORE INSERT OR UPDATE ON "MantencionAsignacion"
  FOR EACH ROW EXECUTE FUNCTION mantencion_asignacion_validate();
COMMIT;
