/**
 * Legacy entry point kept for `useRealtimeSync`. Delegates to the same
 * singleton instance as `./index.ts` (`getRealtimeClient`) so the app never
 * opens more than one realtime connection per tab regardless of which
 * module a component imports from.
 */

'use client';

import { getRealtimeClient as getSharedRealtimeClient, isFirebaseProvider } from './index';
import type { RealtimeClient } from './types';

export function getRealtimeClient(): RealtimeClient {
  return getSharedRealtimeClient();
}

export { isFirebaseProvider };
