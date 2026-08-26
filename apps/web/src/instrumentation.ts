declare global {
  // eslint-disable-next-line no-var
  var __authBackgroundWorkersStarted: boolean | undefined;
}

export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    if (globalThis.__authBackgroundWorkersStarted) return;
    globalThis.__authBackgroundWorkersStarted = true;
    await import('./instrumentation-node');
  }
}
