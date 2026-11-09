BEGIN;
-- No se eliminan duplicados si una versión anterior ya los creó: en ese
-- estado la migración se niega a continuar y exige revisar los datos.
CREATE UNIQUE INDEX "Ticket_tenantId_solicitudOrigenId_unique"
  ON "Ticket" ("tenantId", "solicitudOrigenId") WHERE "solicitudOrigenId" IS NOT NULL;
COMMIT;
