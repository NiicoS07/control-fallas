import { dispatchOneAuthMail } from './lib/auth/mail-worker';
import { authMailAdapter } from './lib/auth/mail-adapter';
import { cleanupExpiredIdempotencyRecords } from './lib/api/idempotency';

const MAIL_LOOP_INTERVAL_MS = 5_000;
const IDEMPOTENCY_CLEANUP_INTERVAL_MS = 60 * 60 * 1000;

const workerId = `mail-worker-${process.pid}`;

async function drainAuthMail() {
  try {
    let dispatchedOne = true;
    while (dispatchedOne) {
      dispatchedOne = await dispatchOneAuthMail(workerId, authMailAdapter);
    }
  } catch (error) {
    console.error('[auth-mail-worker] loop error', error);
  }
}

async function runIdempotencyCleanup() {
  try {
    await cleanupExpiredIdempotencyRecords();
  } catch (error) {
    console.error('[idempotency-cleanup] error', error);
  }
}

setInterval(drainAuthMail, MAIL_LOOP_INTERVAL_MS);
setInterval(runIdempotencyCleanup, IDEMPOTENCY_CLEANUP_INTERVAL_MS);

void drainAuthMail();
void runIdempotencyCleanup();
