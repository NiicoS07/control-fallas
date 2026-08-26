-- AlterTable
ALTER TABLE "AuthCredential" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- AlterTable
ALTER TABLE "AuthMailDelivery" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- AlterTable
ALTER TABLE "AuthRateLimit" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- AlterTable
ALTER TABLE "IdempotencyRecord" ALTER COLUMN "updatedAt" DROP DEFAULT;
