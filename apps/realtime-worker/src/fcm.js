const { createDecipheriv, createHash } = require('crypto');
const { cert, getApps, initializeApp } = require('firebase-admin/app');
const { getMessaging } = require('firebase-admin/messaging');

const APP_NAME = 'control-fallas-fcm';

function serviceAccountFromEnv(env) {
  if (env.FIREBASE_SERVICE_ACCOUNT_KEY) {
    try { return JSON.parse(env.FIREBASE_SERVICE_ACCOUNT_KEY); }
    catch { throw new Error('FCM_SERVICE_ACCOUNT_INVALID'); }
  }
  if (env.FIREBASE_PROJECT_ID && env.FIREBASE_CLIENT_EMAIL && env.FIREBASE_PRIVATE_KEY) {
    return {
      projectId: env.FIREBASE_PROJECT_ID,
      clientEmail: env.FIREBASE_CLIENT_EMAIL,
      privateKey: env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, '\n'),
    };
  }
  throw new Error('FCM_CREDENTIALS_MISSING');
}

function hasFcmCredentials(env = process.env) {
  return Boolean(env.FIREBASE_SERVICE_ACCOUNT_KEY || (env.FIREBASE_PROJECT_ID && env.FIREBASE_CLIENT_EMAIL && env.FIREBASE_PRIVATE_KEY));
}

function fcmApp(env = process.env) {
  const existing = getApps().find(app => app.name === APP_NAME);
  if (existing) return existing;
  return initializeApp({ credential: cert(serviceAccountFromEnv(env)) }, 'control-fallas-fcm');
}

function decryptPushToken(ciphertext, env = process.env) {
  const secret = env.PUSH_DEVICE_ENCRYPTION_KEY || env.NEXTAUTH_SECRET;
  if (!secret) throw new Error('PUSH_DEVICE_ENCRYPTION_KEY_MISSING');
  const bytes = Buffer.from(ciphertext, 'base64');
  if (bytes.length < 29) throw new Error('PUSH_TOKEN_CIPHERTEXT_INVALID');
  const key = createHash('sha256').update(`push-device:${secret}`, 'utf8').digest();
  const decipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12));
  decipher.setAuthTag(bytes.subarray(12, 28));
  return Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString('utf8');
}

function buildFcmDataOnlyMessage({ token, tenantId, eventId, installationId, generation }) {
  if (!token || !tenantId || !eventId || !installationId || !Number.isInteger(generation)) {
    throw new Error('FCM_DELIVERY_INVALID');
  }
  const data = {
    tenantId: String(tenantId),
    eventId: String(eventId),
    installationId: String(installationId),
    generation: String(generation),
  };
  return { token, data };
}

async function sendFcmDataOnly(input, env = process.env) {
  return getMessaging(fcmApp(env)).send(buildFcmDataOnlyMessage(input));
}

module.exports = { APP_NAME, buildFcmDataOnlyMessage, decryptPushToken, hasFcmCredentials, sendFcmDataOnly };
