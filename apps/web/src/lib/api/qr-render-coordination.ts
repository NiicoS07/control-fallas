// Deterministic seam for the PostgreSQL race tests, confined to the test
// environment so no mutable singleton hook ships in the production bundle's
// reachable state: outside NODE_ENV=test both functions are no-ops.
let qrRenderTestHook: (() => Promise<void>) | null = null;

export function setQrRenderTestHook(hook: (() => Promise<void>) | null): void {
  if (process.env.NODE_ENV !== 'test') return;
  qrRenderTestHook = hook;
}

export async function runQrRenderTestHook(): Promise<void> {
  if (process.env.NODE_ENV !== 'test') return;
  await qrRenderTestHook?.();
}
