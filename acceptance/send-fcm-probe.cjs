const { createHmac, randomUUID } = require('crypto');
const path = require('path');
const { PrismaClient } = require('@prisma/client');
const dotenv = require('dotenv');

const root = path.resolve(__dirname, '..');
dotenv.config({ path: path.join(root, 'apps/web/.env.local') });
// The root env contains the complete Admin SDK PEM used by the worker. The
// web-local file intentionally carries only a placeholder in this workspace.
dotenv.config({ path: path.join(root, '.env'), override: true });

const { decryptPushToken, sendFcmDataOnly } = require('../apps/realtime-worker/src/fcm');

async function main() {
  const targetToken = process.env.FCM_ACCEPTANCE_TARGET_TOKEN;
  const directInstallationId = process.env.FCM_ACCEPTANCE_INSTALLATION_ID;
  const directGeneration = Number.parseInt(process.env.FCM_ACCEPTANCE_GENERATION || '', 10);
  if (targetToken && directInstallationId && Number.isInteger(directGeneration)) {
    const eventId = process.argv[2] || randomUUID();
    const messageId = await sendFcmDataOnly({
      token: targetToken,
      tenantId: 'acceptance-probe',
      eventId,
      installationId: directInstallationId,
      generation: directGeneration,
    });
    console.log(JSON.stringify({ eventId, messageId, generation: directGeneration }));
    return;
  }
  const dedupeKey =
    process.env.PUSH_DEVICE_DEDUPE_KEY ||
    process.env.PUSH_DEVICE_ENCRYPTION_KEY ||
    process.env.NEXTAUTH_SECRET;
  if (!targetToken || !dedupeKey) throw new Error('FCM_ACCEPTANCE_INPUT_MISSING');

  const fingerprint = createHmac('sha256', dedupeKey)
    .update(targetToken, 'utf8')
    .digest('hex');
  const prisma = new PrismaClient();
  try {
    const device = await prisma.pushDevice.findUnique({
      where: { tokenFingerprint: fingerprint },
      select: {
        tenantId: true,
        installationId: true,
        generation: true,
        state: true,
        leaseExpiresAt: true,
        tokenCiphertext: true,
      },
    });
    if (!device || device.state !== 'ACTIVE') throw new Error('FCM_ACCEPTANCE_DEVICE_NOT_ACTIVE');
    if (device.leaseExpiresAt <= new Date()) throw new Error('FCM_ACCEPTANCE_LEASE_EXPIRED');
    const registeredToken = decryptPushToken(device.tokenCiphertext);
    if (registeredToken !== targetToken) throw new Error('FCM_ACCEPTANCE_TOKEN_MISMATCH');

    const eventId = process.argv[2] || randomUUID();
    const messageId = await sendFcmDataOnly({
      token: targetToken,
      tenantId: device.tenantId,
      eventId,
      installationId: device.installationId,
      generation: device.generation,
    });
    console.log(JSON.stringify({ eventId, messageId, generation: device.generation }));
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
