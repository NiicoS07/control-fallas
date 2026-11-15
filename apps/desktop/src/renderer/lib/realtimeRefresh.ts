/** Only refetch the datasets named by the canonical frame. */
export function invalidatedDatasets(frame: any, labId: number | null): { lab: boolean; tickets: boolean } {
  if (frame?.gapDetected || frame?.dirtyAll || frame?.resync) return { lab: true, tickets: true };
  const keys: string[] = Array.isArray(frame?.queryKeys) ? frame.queryKeys : [];
  return {
    lab: keys.some(key => key.includes(':equipment:') ||
      (labId !== null && key.endsWith(`:lab:${labId}:layout`))),
    tickets: keys.some(key => key.includes(':tickets:') || key.includes(':ticket:')),
  };
}

export const DATA_STALE_AFTER_MS = 120_000;
export function dataIsStale(updatedAt: number, now: number): boolean {
  return now - updatedAt >= DATA_STALE_AFTER_MS;
}

export function staleRefreshDue(updatedAt: number, lastAttempt: number, now: number): boolean {
  return dataIsStale(updatedAt, now) && now - lastAttempt >= 30_000;
}

/** Merge bursts; an event arriving during a read requests one final fresh read. */
export function createRefreshQueue<T>(load: (input: T) => Promise<void>) {
  let pending: { input: T } | null = null;
  let running: Promise<void> | null = null;
  return {
    request(input: T): Promise<void> {
      pending = { input };
      if (!running) {
        running = Promise.resolve().then(async () => {
          while (pending) {
            const next = pending;
            pending = null;
            await load(next.input);
          }
        }).finally(() => { running = null; });
      }
      return running;
    },
  };
}
