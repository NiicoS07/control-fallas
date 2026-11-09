-- Detener web/worker/móvil/escritorio y respaldar antes. Nunca descartar trabajo.
BEGIN;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = '"Ticket"'::regclass
    AND attname = 'mantencionProgramada' AND NOT attisdropped) THEN
    RAISE NOTICE 'Mantenciones programadas ya revertidas';
    RETURN;
  END IF;
  IF EXISTS (SELECT 1 FROM "Ticket" WHERE "mantencionProgramada") THEN
    RAISE EXCEPTION 'Hay mantenciones programadas: exportar y restaurar un respaldo coordinado; rollback se niega a perder trabajo';
  END IF;
  IF to_regclass('mantencion_programada_tipos_backup') IS NULL THEN
    RAISE EXCEPTION 'Falta respaldo del catalogo';
  END IF;
  UPDATE "TipoFalla" t SET "tipoReporte" = b."tipoReporte"
    FROM mantencion_programada_tipos_backup b
    WHERE t.id = b.id AND t."tenantId" = b."tenantId"
      AND t.nombre IN ('Mouse', 'Teclado') AND t."tipoReporte" = 'FALLA';
  DROP TABLE "MantencionAsignacion";
  DROP FUNCTION mantencion_asignacion_validate();
  ALTER TABLE "TicketEquipoItem" DROP COLUMN "resultadoPorId", DROP COLUMN "resultadoPorNombre";
  ALTER TABLE "Ticket" DROP COLUMN "mantencionProgramada", DROP COLUMN periodo,
    DROP COLUMN "solicitudOrigenTenantId", DROP COLUMN "solicitudOrigenId";
END $$;
COMMIT;
