CREATE TABLE "realtime_config" (
  "id" TEXT NOT NULL DEFAULT 'default',
  "configVersion" INTEGER NOT NULL,
  "mode" TEXT NOT NULL,
  "effectiveAt" TIMESTAMP(3) NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "realtime_config_pkey" PRIMARY KEY ("id")
);
