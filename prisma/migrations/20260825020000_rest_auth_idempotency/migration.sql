-- REST/auth/idempotency foundation. This deliberately does not add domain
-- events, outbox rows, or aggregate versions (ticket 2 owns those concerns).

CREATE TYPE "PrincipalKind" AS ENUM ('USER', 'DESKTOP_CREDENTIAL', 'ANONYMOUS');
CREATE TYPE "IdempotencyStatus" AS ENUM ('IN_FLIGHT', 'COMPLETED');
CREATE TYPE "AuthMailTemplate" AS ENUM ('ACTIVATION', 'RESET_PASSWORD');
CREATE TYPE "AuthMailStatus" AS ENUM ('PENDING', 'PROCESSING', 'SENT', 'EXPIRED', 'FAILED');
CREATE TYPE "RevocationStatus" AS ENUM ('PENDING', 'PROCESSING', 'PROCESSED');
CREATE TYPE "RevocationReason" AS ENUM ('INACTIVE', 'ROLE_CHANGED', 'DELETED', 'PASSWORD_CHANGED', 'RESET', 'LOGOUT', 'RENEW', 'ACTIVATED');

ALTER TABLE "Usuario" ADD COLUMN "authEpoch" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "CredencialDocente" ADD COLUMN "authEpoch" INTEGER NOT NULL DEFAULT 0;

CREATE TABLE "AuthCredential" (
  "userId" TEXT NOT NULL,
  "passwordHash" TEXT,
  "passwordChangedAt" TIMESTAMP(3),
  "activationTokenHash" TEXT,
  "activationExpiresAt" TIMESTAMP(3),
  "activationConsumedAt" TIMESTAMP(3),
  "resetTokenHash" TEXT,
  "resetExpiresAt" TIMESTAMP(3),
  "resetConsumedAt" TIMESTAMP(3),
  "credentialVersion" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AuthCredential_pkey" PRIMARY KEY ("userId")
);

-- Preserve existing password hashes during an in-place migration. Legacy
-- plaintext activation/reset tokens are intentionally invalidated rather than
-- copied into the new hash-only credential store.
INSERT INTO "AuthCredential" ("userId", "passwordHash", "passwordChangedAt", "credentialVersion")
SELECT "id", "passwordHash", "updatedAt", 1 FROM "Usuario";

CREATE UNIQUE INDEX "AuthCredential_activationTokenHash_key" ON "AuthCredential"("activationTokenHash");
CREATE UNIQUE INDEX "AuthCredential_resetTokenHash_key" ON "AuthCredential"("resetTokenHash");
ALTER TABLE "AuthCredential" ADD CONSTRAINT "AuthCredential_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "Usuario"("id") ON DELETE CASCADE ON UPDATE CASCADE;

DROP INDEX IF EXISTS "Usuario_tokenVerificacion_key";
DROP INDEX IF EXISTS "Usuario_tokenResetPass_key";
ALTER TABLE "Usuario"
  DROP COLUMN "passwordHash",
  DROP COLUMN "tokenVerificacion",
  DROP COLUMN "tokenExpiracion",
  DROP COLUMN "tokenResetPass",
  DROP COLUMN "tokenResetExpira";

CREATE TABLE "IdempotencyRecord" (
  "id" TEXT NOT NULL,
  "principalKind" "PrincipalKind" NOT NULL,
  "principalId" TEXT NOT NULL,
  "routeId" TEXT NOT NULL,
  "key" TEXT NOT NULL,
  "requestId" TEXT NOT NULL,
  "requestHash" TEXT NOT NULL,
  "correlationId" TEXT NOT NULL,
  "status" "IdempotencyStatus" NOT NULL DEFAULT 'IN_FLIGHT',
  "responseStatus" INTEGER,
  "responseMediaType" TEXT,
  "responseHeaders" JSONB,
  "responseBody" BYTEA,
  "attempts" INTEGER NOT NULL DEFAULT 1,
  "leaseExpiresAt" TIMESTAMP(3) NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "IdempotencyRecord_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "IdempotencyRecord_principalKind_principalId_routeId_key_key"
  ON "IdempotencyRecord"("principalKind", "principalId", "routeId", "key");
CREATE INDEX "IdempotencyRecord_status_leaseExpiresAt_idx" ON "IdempotencyRecord"("status", "leaseExpiresAt");
CREATE INDEX "IdempotencyRecord_expiresAt_idx" ON "IdempotencyRecord"("expiresAt");

CREATE TABLE "AuthMailDelivery" (
  "id" TEXT NOT NULL,
  "commandId" TEXT NOT NULL,
  "template" "AuthMailTemplate" NOT NULL,
  "recipient" TEXT NOT NULL,
  "tokenCiphertext" TEXT,
  "keyGeneration" INTEGER NOT NULL,
  "status" "AuthMailStatus" NOT NULL DEFAULT 'PENDING',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "leaseOwner" TEXT,
  "leaseExpiresAt" TIMESTAMP(3),
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "sentAt" TIMESTAMP(3),
  "lastError" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AuthMailDelivery_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "AuthMailDelivery_commandId_template_recipient_key"
  ON "AuthMailDelivery"("commandId", "template", "recipient");
CREATE INDEX "AuthMailDelivery_status_leaseExpiresAt_idx" ON "AuthMailDelivery"("status", "leaseExpiresAt");
CREATE INDEX "AuthMailDelivery_expiresAt_idx" ON "AuthMailDelivery"("expiresAt");

CREATE TABLE "AuthRateLimit" (
  "id" TEXT NOT NULL,
  "routeId" TEXT NOT NULL,
  "subjectHash" TEXT NOT NULL,
  "windowStart" TIMESTAMP(3) NOT NULL,
  "count" INTEGER NOT NULL DEFAULT 1,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AuthRateLimit_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "AuthRateLimit_routeId_subjectHash_windowStart_key"
  ON "AuthRateLimit"("routeId", "subjectHash", "windowStart");
CREATE INDEX "AuthRateLimit_expiresAt_idx" ON "AuthRateLimit"("expiresAt");

CREATE TABLE "session_revocations" (
  "controlId" TEXT NOT NULL,
  "sessionId" TEXT NOT NULL,
  "principalKind" "PrincipalKind" NOT NULL,
  "principalId" TEXT NOT NULL,
  "tenantId" TEXT,
  "authEpoch" INTEGER NOT NULL,
  "reason" "RevocationReason" NOT NULL,
  "status" "RevocationStatus" NOT NULL DEFAULT 'PENDING',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "leaseOwner" TEXT,
  "leaseExpiresAt" TIMESTAMP(3),
  "processedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "session_revocations_pkey" PRIMARY KEY ("controlId")
);
CREATE UNIQUE INDEX "session_revocations_sessionId_key" ON "session_revocations"("sessionId");
CREATE INDEX "session_revocations_principalKind_principalId_idx" ON "session_revocations"("principalKind", "principalId");
CREATE INDEX "session_revocations_status_leaseExpiresAt_idx" ON "session_revocations"("status", "leaseExpiresAt");
CREATE INDEX "session_revocations_createdAt_idx" ON "session_revocations"("createdAt");

CREATE TABLE "principal_revocations" (
  "controlId" TEXT NOT NULL,
  "principalKind" "PrincipalKind" NOT NULL,
  "principalId" TEXT NOT NULL,
  "tenantId" TEXT,
  "authEpoch" INTEGER NOT NULL,
  "reason" "RevocationReason" NOT NULL,
  "status" "RevocationStatus" NOT NULL DEFAULT 'PENDING',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "leaseOwner" TEXT,
  "leaseExpiresAt" TIMESTAMP(3),
  "processedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "principal_revocations_pkey" PRIMARY KEY ("controlId")
);
CREATE INDEX "principal_revocations_principalKind_principalId_authEpoch_idx"
  ON "principal_revocations"("principalKind", "principalId", "authEpoch");
CREATE INDEX "principal_revocations_status_leaseExpiresAt_idx" ON "principal_revocations"("status", "leaseExpiresAt");
CREATE INDEX "principal_revocations_createdAt_idx" ON "principal_revocations"("createdAt");

-- LISTEN/NOTIFY is a wake-up only; consumers also poll durable rows.
CREATE OR REPLACE FUNCTION cf_notify_session_revocation() RETURNS trigger AS $$
BEGIN
  PERFORM pg_notify('cf_session_revocation', NEW."controlId");
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "session_revocations_notify"
  AFTER INSERT ON "session_revocations"
  FOR EACH ROW EXECUTE FUNCTION cf_notify_session_revocation();

CREATE TRIGGER "principal_revocations_notify"
  AFTER INSERT ON "principal_revocations"
  FOR EACH ROW EXECUTE FUNCTION cf_notify_session_revocation();
