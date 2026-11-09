-- Run with application and worker STOPPED, after backing up the database.
-- Restore the app version preceding credential-per-laboratory at the same time.
BEGIN;
DROP TRIGGER credential_lab_project ON "CredencialDocente";
DROP TRIGGER credential_lab_lock ON "CredencialDocente";
DROP TRIGGER equipment_credential_from_lab ON "Equipo";
DROP FUNCTION credential_lab_project();
DROP FUNCTION credential_lab_lock();
DROP FUNCTION equipment_credential_from_lab();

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
SELECT 'credential-lab-rollback-' || id, 'DESKTOP_CREDENTIAL', id, "tenantId", "authEpoch", 'RESET'
FROM "CredencialDocente";
ALTER TABLE "CredencialDocente" DROP COLUMN "laboratorioId", DROP COLUMN "revisionAsignacion";
-- Keep both snapshot tables for audit. Archive/drop them explicitly before
-- reapplying this migration. Prisma migration bookkeeping is operational.
COMMIT;
