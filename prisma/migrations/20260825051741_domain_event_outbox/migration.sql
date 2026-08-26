-- CreateEnum
CREATE TYPE "AggregateType" AS ENUM ('TICKET', 'TICKET_ITEM', 'EQUIPMENT', 'LABORATORY', 'CLASSROOM', 'FLOOR', 'USER', 'CREDENTIAL');

-- CreateEnum
CREATE TYPE "DomainEventType" AS ENUM ('TicketChanged', 'TicketItemChanged', 'EquipmentChanged', 'LaboratoryChanged', 'ClassroomChanged', 'FloorChanged', 'UserChanged', 'CredentialChanged');

-- CreateEnum
CREATE TYPE "EventActorKind" AS ENUM ('USER', 'DESKTOP_CREDENTIAL', 'SYSTEM');

-- CreateEnum
CREATE TYPE "DeliverySink" AS ENUM ('SOCKET', 'FCM');

-- CreateEnum
CREATE TYPE "DeliveryStatus" AS ENUM ('PENDING', 'PROCESSING', 'DELIVERED', 'FAILED', 'DEAD_LETTER');

-- CreateEnum
CREATE TYPE "PushDeviceState" AS ENUM ('ACTIVE', 'REVOKED', 'EXPIRED');

-- AlterTable
ALTER TABLE "Aula" ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "CredencialDocente" ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "Equipo" ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "Laboratorio" ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "Piso" ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "Ticket" ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "TicketEquipoItem" ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "Usuario" ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 1;

-- CreateTable
CREATE TABLE "PushDevice" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "installationId" TEXT NOT NULL,
    "generation" INTEGER NOT NULL DEFAULT 1,
    "rowVersion" INTEGER NOT NULL DEFAULT 1,
    "expectedUserId" TEXT NOT NULL,
    "platform" TEXT NOT NULL,
    "tokenCiphertext" TEXT NOT NULL,
    "tokenFingerprint" TEXT NOT NULL,
    "keyGeneration" INTEGER NOT NULL DEFAULT 1,
    "state" "PushDeviceState" NOT NULL DEFAULT 'ACTIVE',
    "leaseExpiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PushDevice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DomainEvent" (
    "eventId" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "correlationId" TEXT NOT NULL,
    "schemaVersion" INTEGER NOT NULL DEFAULT 1,
    "type" "DomainEventType" NOT NULL,
    "aggregateType" "AggregateType" NOT NULL,
    "aggregateId" TEXT NOT NULL,
    "aggregateVersion" INTEGER NOT NULL,
    "actorKind" "EventActorKind" NOT NULL,
    "actorId" TEXT NOT NULL,
    "actorRole" TEXT,
    "changeKinds" TEXT[],
    "beforeScopes" JSONB NOT NULL,
    "afterScopes" JSONB NOT NULL,
    "queryKeys" JSONB NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL,
    "payload" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DomainEvent_pkey" PRIMARY KEY ("eventId")
);

-- CreateTable
CREATE TABLE "EventDelivery" (
    "id" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "sink" "DeliverySink" NOT NULL,
    "destinationKey" TEXT NOT NULL,
    "orderingKey" TEXT NOT NULL,
    "pushDeviceId" TEXT,
    "status" "DeliveryStatus" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "leaseOwner" TEXT,
    "leaseExpiresAt" TIMESTAMP(3),
    "availableAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastError" TEXT,
    "deliveredAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EventDelivery_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PushDevice_tenantId_expectedUserId_idx" ON "PushDevice"("tenantId", "expectedUserId");

-- CreateIndex
CREATE INDEX "PushDevice_tenantId_state_idx" ON "PushDevice"("tenantId", "state");

-- CreateIndex
CREATE UNIQUE INDEX "PushDevice_tenantId_id_key" ON "PushDevice"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "PushDevice_installationId_generation_key" ON "PushDevice"("installationId", "generation");

-- CreateIndex
CREATE UNIQUE INDEX "PushDevice_tokenFingerprint_key" ON "PushDevice"("tokenFingerprint");

-- CreateIndex
CREATE INDEX "DomainEvent_tenantId_correlationId_idx" ON "DomainEvent"("tenantId", "correlationId");

-- CreateIndex
CREATE INDEX "DomainEvent_tenantId_occurredAt_idx" ON "DomainEvent"("tenantId", "occurredAt");

-- CreateIndex
CREATE UNIQUE INDEX "DomainEvent_tenantId_aggregateType_aggregateId_aggregateVer_key" ON "DomainEvent"("tenantId", "aggregateType", "aggregateId", "aggregateVersion");

-- CreateIndex
CREATE INDEX "EventDelivery_sink_destinationKey_orderingKey_status_availa_idx" ON "EventDelivery"("sink", "destinationKey", "orderingKey", "status", "availableAt");

-- CreateIndex
CREATE INDEX "EventDelivery_tenantId_status_idx" ON "EventDelivery"("tenantId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "EventDelivery_eventId_sink_destinationKey_key" ON "EventDelivery"("eventId", "sink", "destinationKey");

-- AddForeignKey
ALTER TABLE "PushDevice" ADD CONSTRAINT "PushDevice_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PushDevice" ADD CONSTRAINT "PushDevice_tenantId_expectedUserId_fkey" FOREIGN KEY ("tenantId", "expectedUserId") REFERENCES "Usuario"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DomainEvent" ADD CONSTRAINT "DomainEvent_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EventDelivery" ADD CONSTRAINT "EventDelivery_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "DomainEvent"("eventId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EventDelivery" ADD CONSTRAINT "EventDelivery_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EventDelivery" ADD CONSTRAINT "EventDelivery_pushDeviceId_fkey" FOREIGN KEY ("pushDeviceId") REFERENCES "PushDevice"("id") ON DELETE SET NULL ON UPDATE CASCADE;
