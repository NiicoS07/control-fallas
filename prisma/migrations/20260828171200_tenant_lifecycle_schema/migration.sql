-- CreateEnum
CREATE TYPE "TenantStatus" AS ENUM ('PREPARATION', 'ACTIVE', 'SUSPENDED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "UserAccountState" AS ENUM ('INVITED', 'ACTIVE', 'DISABLED');

-- AlterEnum
ALTER TYPE "RevocationReason" ADD VALUE 'TENANT_SUSPENDED';

-- AlterTable
ALTER TABLE "Tenant" ADD COLUMN     "accessEpoch" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "firstActivatedAt" TIMESTAMP(3),
ADD COLUMN     "primaryAdminId" TEXT,
ADD COLUMN     "provisionedAt" TIMESTAMP(3),
ADD COLUMN     "status" "TenantStatus" NOT NULL DEFAULT 'PREPARATION',
ADD COLUMN     "statusChangedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "Usuario" ADD COLUMN     "accountState" "UserAccountState" NOT NULL DEFAULT 'INVITED';

-- CreateTable
CREATE TABLE "tenant_brandings" (
    "tenantId" TEXT NOT NULL,
    "primaryColor" TEXT NOT NULL,
    "accentColor" TEXT NOT NULL,
    "logoAssetId" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "publishedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "tenant_brandings_pkey" PRIMARY KEY ("tenantId")
);

-- CreateTable
CREATE TABLE "tenant_branding_assets" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "sha256" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "bytes" BYTEA NOT NULL,
    "byteLength" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tenant_branding_assets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tenant_quotas" (
    "tenantId" TEXT NOT NULL,
    "maxAdmins" INTEGER NOT NULL,
    "maxSupportUsers" INTEGER NOT NULL,
    "maxEquipment" INTEGER NOT NULL,
    "maxSpaces" INTEGER NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "tenant_quotas_pkey" PRIMARY KEY ("tenantId")
);

-- CreateTable
CREATE TABLE "tenant_onboardings" (
    "tenantId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "nombre" TEXT NOT NULL,
    "apellido" TEXT NOT NULL,
    "rut" TEXT NOT NULL,
    "telefono" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "updatedBy" TEXT,

    CONSTRAINT "tenant_onboardings_pkey" PRIMARY KEY ("tenantId")
);

-- CreateTable
CREATE TABLE "platform_audit_logs" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "tenantId" TEXT NOT NULL,
    "actorUserId" TEXT NOT NULL,
    "actorName" TEXT NOT NULL,
    "actorEmail" TEXT NOT NULL,
    "commandId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "reason" TEXT,
    "beforeSnapshot" JSONB,
    "afterSnapshot" JSONB,
    "metadata" JSONB,

    CONSTRAINT "platform_audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tenant_revocations" (
    "controlId" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "accessEpoch" INTEGER NOT NULL,
    "reason" "RevocationReason" NOT NULL,
    "status" "RevocationStatus" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "leaseOwner" TEXT,
    "leaseExpiresAt" TIMESTAMP(3),
    "processedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tenant_revocations_pkey" PRIMARY KEY ("controlId")
);

-- CreateIndex
CREATE UNIQUE INDEX "tenant_branding_assets_tenantId_sha256_key" ON "tenant_branding_assets"("tenantId", "sha256");

-- CreateIndex
CREATE UNIQUE INDEX "tenant_branding_assets_tenantId_id_key" ON "tenant_branding_assets"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "platform_audit_logs_commandId_key" ON "platform_audit_logs"("commandId");

-- CreateIndex
CREATE INDEX "platform_audit_logs_tenantId_createdAt_idx" ON "platform_audit_logs"("tenantId", "createdAt");

-- CreateIndex
CREATE INDEX "platform_audit_logs_actorUserId_idx" ON "platform_audit_logs"("actorUserId");

-- CreateIndex
CREATE INDEX "tenant_revocations_status_leaseExpiresAt_idx" ON "tenant_revocations"("status", "leaseExpiresAt");

-- CreateIndex
CREATE INDEX "tenant_revocations_createdAt_idx" ON "tenant_revocations"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "tenant_revocations_tenantId_accessEpoch_key" ON "tenant_revocations"("tenantId", "accessEpoch");

-- CreateIndex
CREATE INDEX "Tenant_status_idx" ON "Tenant"("status");

-- CreateIndex
CREATE INDEX "Usuario_tenantId_accountState_idx" ON "Usuario"("tenantId", "accountState");

-- AddForeignKey
ALTER TABLE "Tenant" ADD CONSTRAINT "Tenant_primaryAdminId_fkey" FOREIGN KEY ("primaryAdminId") REFERENCES "Usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tenant_brandings" ADD CONSTRAINT "tenant_brandings_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tenant_brandings" ADD CONSTRAINT "tenant_brandings_tenantId_logoAssetId_fkey" FOREIGN KEY ("tenantId", "logoAssetId") REFERENCES "tenant_branding_assets"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tenant_branding_assets" ADD CONSTRAINT "tenant_branding_assets_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tenant_quotas" ADD CONSTRAINT "tenant_quotas_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tenant_onboardings" ADD CONSTRAINT "tenant_onboardings_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "platform_audit_logs" ADD CONSTRAINT "platform_audit_logs_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tenant_revocations" ADD CONSTRAINT "tenant_revocations_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- CheckConstraint: TenantQuota limits must be positive; no NULL/0/unlimited sentinel.
ALTER TABLE "tenant_quotas" ADD CONSTRAINT "tenant_quotas_positive_chk"
  CHECK ("maxAdmins" > 0 AND "maxSupportUsers" > 0 AND "maxEquipment" > 0 AND "maxSpaces" > 0);

-- CheckConstraint: an ACTIVE account must have a verified email.
ALTER TABLE "Usuario" ADD CONSTRAINT "usuario_active_requires_email_verified_chk"
  CHECK ("accountState" != 'ACTIVE' OR "emailVerificado" = true);

-- Backfill: Tenant lifecycle fields for rows that predate this migration.
-- activo=true -> ACTIVE, activo=false -> SUSPENDED; provisionedAt/firstActivatedAt/
-- statusChangedAt default to the tenant's known creation date.
UPDATE "Tenant"
SET "status" = CASE WHEN "activo" THEN 'ACTIVE'::"TenantStatus" ELSE 'SUSPENDED'::"TenantStatus" END,
    "version" = 1,
    "accessEpoch" = 0,
    "provisionedAt" = "createdAt",
    "firstActivatedAt" = "createdAt",
    "statusChangedAt" = "createdAt";

-- Backfill: Usuario.accountState from activo/emailVerificado plus whether the
-- one-shot activation token was ever consumed (see apps/web/src/app/api/auth/activate,
-- which sets AuthCredential.activationConsumedAt only on a successful activation).
-- activo=true && emailVerificado=true                                -> ACTIVE
-- activo=false && emailVerificado=false && activation not consumed   -> INVITED
-- everything else inactive                                           -> DISABLED
UPDATE "Usuario" u
SET "accountState" = CASE
  WHEN u."activo" = true AND u."emailVerificado" = true THEN 'ACTIVE'::"UserAccountState"
  WHEN u."activo" = false AND u."emailVerificado" = false AND EXISTS (
    SELECT 1 FROM "AuthCredential" ac
    WHERE ac."userId" = u."id" AND ac."activationConsumedAt" IS NULL
  ) THEN 'INVITED'::"UserAccountState"
  ELSE 'DISABLED'::"UserAccountState"
END;

-- Seed explicit branding/quota for tenants that already exist, so the ACTIVE
-- readiness invariant (branding+quota required) holds without relying on a
-- later application write. tenant_default gets the current INACAP identity;
-- any other pre-existing tenant gets a distinct, still-explicit placeholder
-- so isolation between tenants is visible immediately.
INSERT INTO "tenant_brandings" ("tenantId", "primaryColor", "accentColor", "version", "publishedAt", "updatedAt")
SELECT id,
  CASE WHEN id = 'tenant_default' THEN '#DC2626' ELSE '#1F2937' END,
  CASE WHEN id = 'tenant_default' THEN '#1F2937' ELSE '#DC2626' END,
  1, now(), now()
FROM "Tenant"
ON CONFLICT ("tenantId") DO NOTHING;

INSERT INTO "tenant_quotas" ("tenantId", "maxAdmins", "maxSupportUsers", "maxEquipment", "maxSpaces", "version", "createdAt", "updatedAt")
SELECT id, 5, 10, 500, 50, 1, now(), now()
FROM "Tenant"
ON CONFLICT ("tenantId") DO NOTHING;
