-- Aplicaciones/worker detenidos y respaldo previo. Solo retira la protección;
-- no reabre solicitudes, no borra mantenciones y no cambia sus enlaces.
BEGIN;
DROP INDEX IF EXISTS "Ticket_tenantId_solicitudOrigenId_unique";
COMMIT;
