/** Renderer-side IPC facade. Network and credentials live exclusively in main. */
type EventCallback = (frame: any) => void | Promise<void>;
type Bridge = Pick<Window['controlFallas'], 'onInvalidation' | 'invoke'>;

export class RealtimeClient {
  private callbacks = new Set<EventCallback>();
  private pending = new Map<string, any>();
  private inFlight = new Set<string>();
  private applied = new Set<string>();
  private unsubscribeBridge: () => void;

  constructor(private bridge: Bridge = window.controlFallas) {
    this.unsubscribeBridge = bridge.onInvalidation(frame => {
      const event = frame as any;
      if (typeof event?.eventId !== 'string' || this.applied.has(event.eventId)) return;
      this.pending.set(event.eventId, event);
      this.deliver(event.eventId);
    });
  }

  private deliver(eventId: string) {
    if (!this.callbacks.size || this.inFlight.has(eventId)) return;
    const frame = this.pending.get(eventId);
    if (!frame) return;
    this.inFlight.add(eventId);
    void Promise.all(Array.from(this.callbacks, callback => Promise.resolve().then(() => callback(frame))))
      .then(async () => {
        await this.bridge.invoke('realtime.applied', { eventId });
        this.pending.delete(eventId);
        this.applied.add(eventId);
        if (this.applied.size > 1000) this.applied.delete(this.applied.values().next().value!);
      })
      .catch(() => { /* Keep pending: no acknowledgement without successful reads. */ })
      .finally(() => this.inFlight.delete(eventId));
  }

  subscribe(_channel: string, callback: EventCallback): () => void {
    this.callbacks.add(callback);
    queueMicrotask(() => { for (const eventId of this.pending.keys()) this.deliver(eventId); });
    // ready-to-show can precede React mounting; recover main's durable inbox.
    void this.bridge.invoke('realtime.pending').then(frames => {
      if (!Array.isArray(frames)) return;
      for (const frame of frames) {
        if (typeof frame?.eventId !== 'string' || this.applied.has(frame.eventId)) continue;
        this.pending.set(frame.eventId, frame);
        this.deliver(frame.eventId);
      }
    }).catch(() => {});
    return () => { this.callbacks.delete(callback); };
  }
  cleanup(): void {
    this.callbacks.clear();
    this.pending.clear();
    this.applied.clear();
    this.unsubscribeBridge();
  }
}

let client: RealtimeClient | null = null;
export function getRealtimeClient(): RealtimeClient { return client ??= new RealtimeClient(); }
