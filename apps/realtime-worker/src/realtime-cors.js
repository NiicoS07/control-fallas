/** One explicit origin policy for Socket.IO and its HTTP configuration. */
function realtimeCorsOptions(env = process.env) {
  const values = [env.NEXTAUTH_URL, ...(env.CF_REALTIME_ALLOWED_ORIGINS || '').split(',')];
  const origins = [...new Set(values
    .filter(value => value?.trim())
    .map(value => new URL(value.trim()).origin))];
  return { origin: origins, credentials: true, methods: ['GET', 'POST', 'OPTIONS'] };
}

module.exports = { realtimeCorsOptions };
