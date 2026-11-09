BEGIN;
-- Retain the exact pre-migration ownership for an operational rollback.
CREATE TABLE credential_lab_migration_credentials AS
SELECT id, "tenantId", "authEpoch", activo FROM "CredencialDocente";
ALTER TABLE credential_lab_migration_credentials ADD PRIMARY KEY (id);
CREATE TABLE credential_lab_migration_equipment AS
SELECT id, "tenantId", "laboratorioId", "aulaId", "credencialDocenteId" FROM "Equipo";
ALTER TABLE credential_lab_migration_equipment ADD PRIMARY KEY (id);

ALTER TABLE "CredencialDocente" ADD COLUMN "laboratorioId" INTEGER;
ALTER TABLE "CredencialDocente" ADD COLUMN "revisionAsignacion" TEXT;
CREATE UNIQUE INDEX "CredencialDocente_tenantId_laboratorioId_key"
  ON "CredencialDocente"("tenantId", "laboratorioId");
ALTER TABLE "CredencialDocente" ADD CONSTRAINT "CredencialDocente_tenantId_laboratorioId_fkey"
  FOREIGN KEY ("tenantId", "laboratorioId") REFERENCES "Laboratorio"("tenantId", id)
  ON DELETE RESTRICT ON UPDATE CASCADE;

-- Only an unambiguous set of equipment (all in ONE lab, none unplaced/in a
-- classroom) is eligible. Never guess between spaces or discard identities.
WITH candidates AS (
  SELECT c.id, c."tenantId", min(e."laboratorioId") AS lab,
    count(e.id) AS n,
    count(DISTINCT e."laboratorioId") AS labs,
    count(e.id) FILTER (WHERE e."laboratorioId" IS NULL) AS unplaced
  FROM "CredencialDocente" c LEFT JOIN "Equipo" e
    ON e."tenantId" = c."tenantId" AND e."credencialDocenteId" = c.id
  GROUP BY c.id, c."tenantId"
), ranked AS (
  SELECT c.id, x.lab,
    row_number() OVER (PARTITION BY c."tenantId", x.lab
      ORDER BY c.activo DESC, c."createdAt", c.id) AS rank
  FROM candidates x JOIN "CredencialDocente" c ON c.id = x.id
  WHERE x.n > 0 AND x.labs = 1 AND x.unplaced = 0
)
UPDATE "CredencialDocente" c SET "laboratorioId" = r.lab
FROM ranked r WHERE r.id = c.id AND r.rank = 1;

UPDATE "CredencialDocente" c SET "revisionAsignacion" = CASE
  WHEN NOT EXISTS (SELECT 1 FROM "Equipo" e WHERE e."credencialDocenteId" = c.id)
    THEN 'SIN_EQUIPOS'
  WHEN (SELECT count(DISTINCT e."laboratorioId") FROM "Equipo" e WHERE e."credencialDocenteId" = c.id) > 1
    THEN 'VARIOS_LABORATORIOS'
  WHEN EXISTS (SELECT 1 FROM "Equipo" e WHERE e."credencialDocenteId" = c.id AND e."laboratorioId" IS NULL)
    THEN 'SIN_LABORATORIO'
  ELSE 'LABORATORIO_CON_OTRA_CREDENCIAL' END
WHERE c."laboratorioId" IS NULL;

-- This column is now a projection for old read DTOs/event producers, including
-- students/projectors and future equipment. It is no longer an editable owner.
UPDATE "Equipo" e SET "credencialDocenteId" = (
  SELECT c.id FROM "CredencialDocente" c
  WHERE c."tenantId" = e."tenantId" AND c."laboratorioId" = e."laboratorioId"
);

-- Invalidate every old token and actively disconnect existing sockets.
UPDATE "CredencialDocente" SET "authEpoch" = "authEpoch" + 1, version = version + 1;
INSERT INTO principal_revocations ("controlId", "principalKind", "principalId", "tenantId", "authEpoch", reason)
-- Epochs increase on every real migration/rollback, so retained revocation
-- history cannot collide when this migration is applied again.
SELECT 'credential-lab-migration-' || id || '-epoch-' || "authEpoch"::text, 'DESKTOP_CREDENTIAL', id, "tenantId", "authEpoch", 'RESET'
FROM "CredencialDocente";

-- Serialize projection writes with credential assignment on the lab row.
CREATE FUNCTION credential_lab_lock() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM id FROM "Laboratorio" WHERE "tenantId" = NEW."tenantId"
    AND id IN (NEW."laboratorioId", CASE WHEN TG_OP = 'UPDATE' THEN OLD."laboratorioId" ELSE NULL END)
    ORDER BY id FOR UPDATE;
  -- A row lock alone does not refresh a Serializable snapshot after waiting.
  -- Touch the MVCC row (without changing the aggregate version) so a stale
  -- concurrent membership/assignment transaction aborts and retries.
  UPDATE "Laboratorio" SET version = version WHERE "tenantId" = NEW."tenantId"
    AND id IN (NEW."laboratorioId", CASE WHEN TG_OP = 'UPDATE' THEN OLD."laboratorioId" ELSE NULL END);
  RETURN NEW;
END $$;
CREATE TRIGGER credential_lab_lock BEFORE INSERT OR UPDATE OF "laboratorioId", "tenantId"
ON "CredencialDocente" FOR EACH ROW EXECUTE FUNCTION credential_lab_lock();

CREATE FUNCTION equipment_credential_from_lab() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."laboratorioId" IS NOT NULL THEN
    PERFORM id FROM "Laboratorio" WHERE "tenantId" = NEW."tenantId" AND id = NEW."laboratorioId" FOR UPDATE;
    UPDATE "Laboratorio" SET version = version WHERE "tenantId" = NEW."tenantId" AND id = NEW."laboratorioId";
  END IF;
  NEW."credencialDocenteId" := (SELECT c.id FROM "CredencialDocente" c
    WHERE c."tenantId" = NEW."tenantId" AND c."laboratorioId" = NEW."laboratorioId");
  RETURN NEW;
END $$;
CREATE TRIGGER equipment_credential_from_lab BEFORE INSERT OR UPDATE OF "laboratorioId", "tenantId", "credencialDocenteId"
ON "Equipo" FOR EACH ROW EXECUTE FUNCTION equipment_credential_from_lab();

CREATE FUNCTION credential_lab_project() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    UPDATE "Equipo" SET "credencialDocenteId" = NULL
      WHERE "tenantId" = OLD."tenantId" AND "credencialDocenteId" = OLD.id;
    RETURN OLD;
  END IF;
  IF TG_OP = 'UPDATE' THEN
    UPDATE "Equipo" SET "credencialDocenteId" = NULL
      WHERE "tenantId" = OLD."tenantId" AND "credencialDocenteId" = OLD.id
      AND (NEW."laboratorioId" IS NULL OR "laboratorioId" IS DISTINCT FROM NEW."laboratorioId");
  END IF;
  UPDATE "Equipo" SET "credencialDocenteId" = NEW.id
    WHERE "tenantId" = NEW."tenantId" AND "laboratorioId" = NEW."laboratorioId";
  RETURN NEW;
END $$;
CREATE TRIGGER credential_lab_project AFTER INSERT OR DELETE OR UPDATE OF "laboratorioId", "tenantId"
ON "CredencialDocente" FOR EACH ROW EXECUTE FUNCTION credential_lab_project();
COMMIT;
