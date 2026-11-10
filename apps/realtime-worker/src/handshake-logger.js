// Bounded diagnostics only. This never participates in the auth decision.
function createHandshakeRejectionLogger({
  write = (...args) => console.warn(...args),
  now = () => Date.now(),
  windowMs = 30_000,
  maxKeys = 256,
  schedule = true,
} = {}) {
  const entries = new Map();
  let windowStartedAt = now();

  function flush() {
    for (const entry of entries.values()) {
      if (entry.suppressed > 0) {
        write(`[realtime] ${entry.suppressed} rechazos adicionales en los últimos ${windowMs / 1000} s`, {
          ...entry.fields, suppressedCount: entry.suppressed, windowSeconds: windowMs / 1000,
        });
      }
    }
    entries.clear();
    windowStartedAt = now();
  }

  function log(code, context = {}, reason = code) {
    if (now() - windowStartedAt >= windowMs) flush();
    // Accept only the diagnostic fields we own. Never copy token/secret or
    // arbitrary context properties, even into a suppressed aggregate.
    let fields = {
      code, reason,
      ...(context.kind ? { principalKind: context.kind } : {}),
      ...(context.id ? { principalId: String(context.id).slice(0, 8) } : {}),
      ...(context.sessionId ? { sessionId: String(context.sessionId).slice(0, 8) } : {}),
    };
    let key = JSON.stringify([reason, fields.principalKind, fields.principalId || fields.sessionId]);
    if (!entries.has(key) && entries.size >= maxKeys) {
      // Do not let a stream of distinct principals grow the map or evade
      // the cap by evicting/recreating buckets in the same window.
      key = 'overflow';
      fields = { code: 'MULTIPLE_REJECTIONS', reason: 'DIAGNOSTIC_KEY_LIMIT' };
    }
    const entry = entries.get(key);
    if (entry) { entry.suppressed++; return; }
    entries.set(key, { fields, suppressed: 0 });
    write('[realtime] handshake rejected', fields);
  }

  const timer = schedule ? setInterval(flush, windowMs) : null;
  timer?.unref();
  return { log, flush, close() { if (timer) clearInterval(timer); flush(); } };
}

module.exports = { createHandshakeRejectionLogger };
