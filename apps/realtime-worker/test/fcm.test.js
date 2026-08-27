const assert = require('node:assert/strict');
const { createCipheriv, createHash, randomBytes } = require('node:crypto');
const { test } = require('node:test');
const { buildFcmDataOnlyMessage, decryptPushToken } = require('../src/fcm');

function encrypt(token, secret) {
  const key = createHash('sha256').update(`push-device:${secret}`, 'utf8').digest();
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(token, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), ciphertext]).toString('base64');
}

test('FCM message has an exact token/data-only envelope and string data', () => {
  const message = buildFcmDataOnlyMessage({ token: 'device-token', tenantId: 'tenant-a', eventId: 'event-a', installationId: '123e4567-e89b-12d3-a456-426614174000', generation: 2 });
  assert.deepEqual(message, {
    token: 'device-token',
    data: { tenantId: 'tenant-a', eventId: 'event-a', installationId: '123e4567-e89b-12d3-a456-426614174000', generation: '2' },
  });
  assert.equal('notification' in message, false);
  assert.equal('topic' in message, false);
  assert.equal('condition' in message, false);
  assert.ok(Object.values(message.data).every(value => typeof value === 'string'));
});

test('worker decrypts tokens written by PushDevice encryption', () => {
  const secret = 'test-encryption-secret';
  assert.equal(decryptPushToken(encrypt('registration-token', secret), { PUSH_DEVICE_ENCRYPTION_KEY: secret }), 'registration-token');
});
