-- Freeze the security predicates that selected an FCM delivery. The worker
-- compares them against the current PushDevice/User row immediately before
-- the provider call, so stale ownership or authorization expires the row.
ALTER TABLE "EventDelivery"
  ADD COLUMN "pushExpectedUserId" TEXT,
  ADD COLUMN "pushRegistrationGeneration" INTEGER,
  ADD COLUMN "pushAuthEpoch" INTEGER;

CREATE INDEX "EventDelivery_pushDeviceId_status_idx"
  ON "EventDelivery"("pushDeviceId", "status");
