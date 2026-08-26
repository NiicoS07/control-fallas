/**
 * Cliente-side durable journal for realtime EventFrames.
 *
 * Backed by localStorage so it survives a tab refresh/kill. Tracks each
 * eventId through RECEIVED -> PENDING -> INVALIDATIONS_APPLIED -> APPLIED,
 * plus a per-aggregate watermark used to detect version gaps that require a
 * full REST resync.
 */

export type JournalState = 'RECEIVED' | 'PENDING' | 'INVALIDATIONS_APPLIED' | 'APPLIED';

export interface EventFrame {
  schemaVersion: number;
  eventId: string;
  type: string;
  aggregate: { type: string; id: string | number; version: number };
  changeKinds?: string[];
  queryKeys: string[];
  occurredAt: string;
}

export interface JournalEntry {
  eventId: string;
  state: JournalState;
  frame: EventFrame;
  receivedAt: number;
  updatedAt: number;
}

interface JournalDoc {
  entries: Record<string, JournalEntry>;
  watermarks: Record<string, number>; // `${aggregate.type}:${aggregate.id}` -> last consecutive version applied
}

const JOURNAL_KEY = 'cf_realtime_journal_v1';
const MAX_ENTRIES = 500;

function hasStorage(): boolean {
  return typeof window !== 'undefined' && !!window.localStorage;
}

function emptyDoc(): JournalDoc {
  return { entries: {}, watermarks: {} };
}

function readDoc(): JournalDoc {
  if (!hasStorage()) return emptyDoc();
  try {
    const raw = window.localStorage.getItem(JOURNAL_KEY);
    if (!raw) return emptyDoc();
    const parsed = JSON.parse(raw) as JournalDoc;
    return { entries: parsed.entries ?? {}, watermarks: parsed.watermarks ?? {} };
  } catch {
    return emptyDoc();
  }
}

function writeDoc(doc: JournalDoc): void {
  if (!hasStorage()) return;
  try {
    // Keep the journal bounded: drop the oldest APPLIED entries first.
    const entries = Object.values(doc.entries);
    if (entries.length > MAX_ENTRIES) {
      const applied = entries.filter((e) => e.state === 'APPLIED').sort((a, b) => a.updatedAt - b.updatedAt);
      const overflow = entries.length - MAX_ENTRIES;
      for (let i = 0; i < Math.min(overflow, applied.length); i++) {
        delete doc.entries[applied[i].eventId];
      }
    }
    window.localStorage.setItem(JOURNAL_KEY, JSON.stringify(doc));
  } catch {
    // best-effort: storage quota errors must not break the realtime pipeline
  }
}

export function aggregateKey(frame: EventFrame): string {
  return `${frame.aggregate.type}:${frame.aggregate.id}`;
}

/** Step 1 of the algorithm: dedupe against APPLIED, otherwise (re)claim as RECEIVED. */
export function journalReceive(frame: EventFrame): { entry: JournalEntry; duplicate: boolean } {
  const doc = readDoc();
  const existing = doc.entries[frame.eventId];
  if (existing?.state === 'APPLIED') {
    return { entry: existing, duplicate: true };
  }
  const now = Date.now();
  const entry: JournalEntry = {
    eventId: frame.eventId,
    state: 'RECEIVED',
    frame,
    receivedAt: existing?.receivedAt ?? now,
    updatedAt: now,
  };
  doc.entries[frame.eventId] = entry;
  writeDoc(doc);
  return { entry, duplicate: false };
}

export function journalSetState(eventId: string, state: JournalState): void {
  const doc = readDoc();
  const entry = doc.entries[eventId];
  if (!entry) return;
  entry.state = state;
  entry.updatedAt = Date.now();
  writeDoc(doc);
}

export function journalGet(eventId: string): JournalEntry | undefined {
  return readDoc().entries[eventId];
}

/** Entries left in a non-terminal state, oldest first — replayed on startup/resume. */
export function journalPending(): JournalEntry[] {
  const doc = readDoc();
  return Object.values(doc.entries)
    .filter((e) => e.state !== 'APPLIED')
    .sort((a, b) => a.receivedAt - b.receivedAt);
}

/**
 * Consecutive-version check against the known watermark for this aggregate.
 * A version that is <= the watermark never regresses it (stale/duplicate
 * delivery); a version more than 1 ahead signals a gap that requires a full
 * resync; exactly watermark+1 (or no prior watermark) advances it normally.
 */
export function checkWatermark(frame: EventFrame): 'advance' | 'stale' | 'gap' {
  const doc = readDoc();
  const key = aggregateKey(frame);
  const known = doc.watermarks[key];
  const version = frame.aggregate.version;
  if (known === undefined) return 'advance';
  if (version <= known) return 'stale';
  if (version === known + 1) return 'advance';
  return 'gap';
}

export function advanceWatermark(frame: EventFrame): void {
  const doc = readDoc();
  const key = aggregateKey(frame);
  const known = doc.watermarks[key] ?? -1;
  if (frame.aggregate.version > known) {
    doc.watermarks[key] = frame.aggregate.version;
    writeDoc(doc);
  }
}

export function setWatermark(aggregateType: string, aggregateId: string | number, version: number): void {
  const doc = readDoc();
  doc.watermarks[`${aggregateType}:${aggregateId}`] = version;
  writeDoc(doc);
}

export function clearJournal(): void {
  if (!hasStorage()) return;
  try {
    window.localStorage.removeItem(JOURNAL_KEY);
  } catch {
    // ignore
  }
}
