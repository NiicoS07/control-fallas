-- Run with application and worker STOPPED, after backing up the database.
-- Restore the app version preceding credential-per-laboratory at the same time.
BEGIN;
DO $rollback$
DECLARE
  has_lab boolean;
  has_revision boolean;
BEGIN
  SELECT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = '"CredencialDocente"'::regclass
    AND attname = 'laboratorioId' AND NOT attisdropped),
    EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = '"CredencialDocente"'::regclass
    AND attname = 'revisionAsignacion' AND NOT attisdropped)
    INTO has_lab, has_revision;

  IF NOT has_lab AND NOT has_revision THEN
    IF EXISTS (SELECT 1 FROM pg_trigger WHERE NOT tgisinternal
      AND ((tgrelid = '"CredencialDocente"'::regclass AND tgname IN ('credential_lab_project', 'credential_lab_lock'))
        OR (tgrelid = '"Equipo"'::regclass AND tgname = 'equipment_credential_from_lab')))
      OR to_regprocedure('credential_lab_project()') IS NOT NULL
      OR to_regprocedure('credential_lab_lock()') IS NOT NULL
      OR to_regprocedure('equipment_credential_from_lab()') IS NOT NULL THEN
      RAISE EXCEPTION 'Rollback de credencial por laboratorio: estado parcial; faltan columnas pero quedan triggers/funciones. No se modifico ningun dato.';
    END IF;
    RAISE NOTICE 'Credencial por laboratorio ya revertida (modelo anterior activo); no se modificaron datos ni revocaciones.';
    RETURN;
  END IF;
  IF NOT has_lab OR NOT has_revision THEN
    RAISE EXCEPTION 'Rollback de credencial por laboratorio: estado parcial de columnas. No se modifico ningun dato.';
  END IF;
  IF to_regclass('credential_lab_migration_equipment') IS NULL
    OR to_regclass('credential_lab_migration_credentials') IS NULL THEN
    RAISE EXCEPTION 'Rollback de credencial por laboratorio: faltan tablas de respaldo; restaurelas antes de continuar. No se modifico ningun dato.';
  END IF;

  DROP TRIGGER IF EXISTS credential_lab_project ON "CredencialDocente";
  DROP TRIGGER IF EXISTS credential_lab_lock ON "CredencialDocente";
  DROP TRIGGER IF EXISTS equipment_credential_from_lab ON "Equipo";
  DROP FUNCTION IF EXISTS credential_lab_project();
  DROP FUNCTION IF EXISTS credential_lab_lock();
  DROP FUNCTION IF EXISTS equipment_credential_from_lab();

  -- Exact pre-migration equipment ownership, only for surviving equipment and
  -- credentials. Rows added after migration start unassigned under the old model.
  UPDATE "Equipo" SET "credencialDocenteId" = NULL;
  UPDATE "Equipo" e SET "credencialDocenteId" = b."credencialDocenteId"
  FROM credential_lab_migration_equipment b
  WHERE e.id = b.id AND e."tenantId" = b."tenantId"
    -- Do not grant an old credential a different lab after a post-deploy move.
    AND e."laboratorioId" IS NOT DISTINCT FROM b."laboratorioId"
    AND e."aulaId" IS NOT DISTINCT FROM b."aulaId"
    AND (b."credencialDocenteId" IS NULL OR EXISTS (
      SELECT 1 FROM "CredencialDocente" c WHERE c.id = b."credencialDocenteId" AND c."tenantId" = e."tenantId"
    ));
  -- Epochs never go backwards, including during rollback. Passwords, activity,
  -- ticket authorship and all records created after deployment are preserved.
  UPDATE "CredencialDocente" SET "authEpoch" = "authEpoch" + 1, version = version + 1;
  INSERT INTO principal_revocations ("controlId", "principalKind", "principalId", "tenantId", "authEpoch", reason)
  SELECT 'credential-lab-rollback-' || id || '-epoch-' || "authEpoch"::text, 'DESKTOP_CREDENTIAL', id, "tenantId", "authEpoch", 'RESET'
  FROM "CredencialDocente";
  ALTER TABLE "CredencialDocente" DROP COLUMN "laboratorioId", DROP COLUMN "revisionAsignacion";
END
$rollback$;
-- Keep both snapshot tables for audit. Archive them explicitly before
-- reapplying this migration. Prisma migration bookkeeping is operational.
COMMIT;
