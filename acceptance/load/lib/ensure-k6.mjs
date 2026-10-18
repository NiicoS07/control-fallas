// Descarga k6 como binario local del worktree (nunca a nivel de sistema).
// Si no hay red o falla la verificación, run.mjs cae a la alternativa con
// autocannon (ver fallback-http.mjs).
import { createHash } from 'node:crypto';
import { createWriteStream, existsSync, chmodSync, mkdirSync } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { execFileSync } from 'node:child_process';
import path from 'node:path';

const VERSION = '0.54.0';
const SHA256 = 'c7f03434854f837b6790ee81572e4b0f955241974c79a43cbb9f8d0fef069589';
const URL = `https://github.com/grafana/k6/releases/download/v${VERSION}/k6-v${VERSION}-linux-amd64.tar.gz`;

export async function ensureK6(binDir) {
  const binPath = path.join(binDir, 'k6');
  if (existsSync(binPath)) return binPath;

  mkdirSync(binDir, { recursive: true });
  const tarPath = path.join(binDir, 'k6.tar.gz');

  const res = await fetch(URL);
  if (!res.ok) throw new Error(`K6_DOWNLOAD_FAILED status=${res.status}`);
  await pipeline(res.body, createWriteStream(tarPath));

  const hash = createHash('sha256');
  const { readFileSync } = await import('node:fs');
  hash.update(readFileSync(tarPath));
  const digest = hash.digest('hex');
  if (digest !== SHA256) throw new Error(`K6_CHECKSUM_MISMATCH expected=${SHA256} actual=${digest}`);

  execFileSync('tar', ['xzf', tarPath, '-C', binDir, '--strip-components=1', `k6-v${VERSION}-linux-amd64/k6`]);
  chmodSync(binPath, 0o755);
  return binPath;
}
