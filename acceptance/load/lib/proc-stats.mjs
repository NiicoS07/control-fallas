// Muestreo de CPU/memoria de un proceso vía /proc, sin dependencias nuevas.
// CLK_TCK es 100 en prácticamente todo Linux x86_64/glibc (lo mismo que usa
// `ps`/`top`); si alguna vez no lo es, el error queda documentado en el
// informe en vez de fallar en silencio.
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const CLK_TCK = 100;

function readStat(pid) {
  const raw = readFileSync(`/proc/${pid}/stat`, 'utf8');
  const afterParen = raw.slice(raw.lastIndexOf(')') + 2);
  const fields = afterParen.split(' ');
  // Tras el nombre entre paréntesis: field 0 es `state`; utime=11, stime=12 (índices 0-based desde field 2 del /proc/pid/stat real).
  const utime = Number(fields[11]);
  const stime = Number(fields[12]);
  return { utime, stime };
}

function readRssMb(pid) {
  const raw = readFileSync(`/proc/${pid}/status`, 'utf8');
  const match = raw.match(/^VmRSS:\s+(\d+) kB/m);
  return match ? Number(match[1]) / 1024 : null;
}

export class ProcessMonitor {
  constructor(pid, label) {
    this.pid = pid;
    this.label = label;
    this.samples = [];
    this._prev = null;
    this._timer = null;
  }

  start(intervalMs = 2000) {
    this._timer = setInterval(() => this._sample(), intervalMs);
    this._sample();
    return this;
  }

  _sample() {
    try {
      const now = Date.now();
      const { utime, stime } = readStat(this.pid);
      const rssMb = readRssMb(this.pid);
      if (this._prev) {
        const dtSeconds = (now - this._prev.now) / 1000;
        const dTicks = (utime + stime) - (this._prev.utime + this._prev.stime);
        const cpuPercent = dtSeconds > 0 ? (dTicks / CLK_TCK) / dtSeconds * 100 : 0;
        this.samples.push({ t: now, cpuPercent, rssMb });
      }
      this._prev = { now, utime, stime };
    } catch {
      // El proceso ya no existe (se cayó o terminó el test); se deja de muestrear ese punto.
    }
  }

  stop() {
    if (this._timer) clearInterval(this._timer);
    return this.summary();
  }

  summary() {
    if (this.samples.length === 0) return { label: this.label, samples: 0 };
    const cpu = this.samples.map((s) => s.cpuPercent).sort((a, b) => a - b);
    const rss = this.samples.map((s) => s.rssMb).filter((v) => v != null);
    const pct = (arr, p) => arr[Math.min(arr.length - 1, Math.floor(arr.length * p))];
    return {
      label: this.label,
      samples: this.samples.length,
      cpuPercent: { p50: pct(cpu, 0.5), p95: pct(cpu, 0.95), max: cpu[cpu.length - 1] },
      rssMb: { avg: rss.reduce((a, b) => a + b, 0) / (rss.length || 1), max: Math.max(...rss, 0) },
    };
  }
}

export function dockerStats(containerId) {
  // Muestreo puntual (no serie) del contenedor de Postgres vía `docker stats
  // --no-stream`. Con `timeout` por si el daemon está ocupado (otros
  // contenedores en la misma máquina): sin esto se vio colgar la corrida
  // completa, dejando procesos vivos porque nunca se llegaba al `finally`.
  try {
    const raw = execFileSync('docker', ['stats', '--no-stream', '--format', '{{.CPUPerc}}\t{{.MemUsage}}', containerId], { encoding: 'utf8', timeout: 10_000 });
    const [cpu, mem] = raw.trim().split('\t');
    return { cpu, mem };
  } catch (error) {
    return { error: String(error?.message || error) };
  }
}
