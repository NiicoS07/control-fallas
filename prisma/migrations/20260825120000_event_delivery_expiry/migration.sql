-- Persist the hard dispatch deadline for time-sensitive deliveries (FCM).
-- Socket deliveries remain NULL and do not expire through this mechanism.
ALTER TABLE "EventDelivery" ADD COLUMN "expiresAt" TIMESTAMP(3);

CREATE INDEX "EventDelivery_status_expiresAt_idx"
  ON "EventDelivery"("status", "expiresAt");
