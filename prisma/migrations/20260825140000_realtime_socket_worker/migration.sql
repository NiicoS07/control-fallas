CREATE TYPE "SocketAcceptanceStatus" AS ENUM ('RECEIVED', 'PROCESSING', 'EMITTED');

CREATE TABLE "socket_acceptances" (
  "id" TEXT NOT NULL,
  "eventId" TEXT NOT NULL,
  "destinationKey" TEXT NOT NULL,
  "orderingKey" TEXT NOT NULL,
  "schemaVersion" INTEGER NOT NULL,
  "requestBodyBytes" BYTEA NOT NULL,
  "requestBodySha256" TEXT NOT NULL,
  "eventFrameBytes" BYTEA NOT NULL,
  "eventFrameSha256" TEXT NOT NULL,
  "status" "SocketAcceptanceStatus" NOT NULL DEFAULT 'RECEIVED',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "leaseOwner" TEXT,
  "leaseExpiresAt" TIMESTAMP(3),
  "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "emittedAt" TIMESTAMP(3),
  "lastError" TEXT,
  CONSTRAINT "socket_acceptances_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "socket_acceptances_eventId_destinationKey_key" ON "socket_acceptances"("eventId", "destinationKey");
CREATE INDEX "socket_acceptances_status_leaseExpiresAt_idx" ON "socket_acceptances"("status", "leaseExpiresAt");
CREATE INDEX "socket_acceptances_destinationKey_orderingKey_status_idx" ON "socket_acceptances"("destinationKey", "orderingKey", "status");

CREATE TABLE "socket_nonces" (
  "nonce" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "socket_nonces_pkey" PRIMARY KEY ("nonce")
);
CREATE INDEX "socket_nonces_expiresAt_idx" ON "socket_nonces"("expiresAt");

CREATE TABLE "revocation_socket_results" (
  "controlId" TEXT NOT NULL,
  "sessionId" TEXT NOT NULL,
  "ackedAt" TIMESTAMP(3),
  "disconnectedAt" TIMESTAMP(3),
  CONSTRAINT "revocation_socket_results_pkey" PRIMARY KEY ("controlId", "sessionId")
);
