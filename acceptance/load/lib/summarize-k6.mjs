// Resume el JSON Lines que exporta `k6 run --out json=...`, agrupado por el
// tag `endpoint` que pone cada request en acceptance/load/k6/scenarios.js.
import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';

function percentile(sorted, p) {
  if (sorted.length === 0) return null;
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))];
}

export async function summarizeK6Jsonl(filePath) {
  const porEndpoint = new Map();
  const overall = [];
  const overallErrors = { server: 0, client: 0 };

  const rl = createInterface({ input: createReadStream(filePath), crlfDelay: Infinity });
  for await (const line of rl) {
    if (!line) continue;
    let point;
    try { point = JSON.parse(line); } catch { continue; }
    if (point.type !== 'Point' || point.metric !== 'http_req_duration') continue;
    const tags = point.data?.tags || {};
    const endpoint = tags.endpoint || tags.name || 'desconocido';
    const value = point.data.value;
    const status = Number(tags.status || 0);
    if (!porEndpoint.has(endpoint)) porEndpoint.set(endpoint, { durations: [], serverErrors: 0, clientErrors: 0 });
    const bucket = porEndpoint.get(endpoint);
    bucket.durations.push(value);
    overall.push(value);
    // status 0 = falla de red/timeout; >=500 = error del servidor; 4xx se
    // reporta aparte porque 401/404/409 pueden ser el resultado esperado de
    // un escenario (login fallido deliberado, equipo ya con ticket activo).
    if (status === 0 || status >= 500) { bucket.serverErrors++; overallErrors.server++; }
    else if (status >= 400) { bucket.clientErrors++; overallErrors.client++; }
  }

  const resumen = (durations, serverErrors, clientErrors) => {
    const sorted = [...durations].sort((a, b) => a - b);
    return {
      count: durations.length,
      serverErrorRate: durations.length ? serverErrors / durations.length : 0,
      clientErrorRate: durations.length ? clientErrors / durations.length : 0,
      p50: percentile(sorted, 0.5),
      p95: percentile(sorted, 0.95),
      p99: percentile(sorted, 0.99),
      max: sorted.length ? sorted[sorted.length - 1] : null,
    };
  };

  const byEndpoint = {};
  for (const [endpoint, { durations, serverErrors, clientErrors }] of porEndpoint) {
    byEndpoint[endpoint] = resumen(durations, serverErrors, clientErrors);
  }

  return { byEndpoint, overall: resumen(overall, overallErrors.server, overallErrors.client) };
}
