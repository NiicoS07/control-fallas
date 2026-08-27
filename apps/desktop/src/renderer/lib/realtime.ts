/** Renderer-side IPC facade. Network and credentials live exclusively in main. */
type EventCallback = (frame: any) => void | Promise<void>;

class RealtimeClient {
  private callbacks = new Set<EventCallback>();
  private unsubscribeBridge: () => void;

  constructor() {
    this.unsubscribeBridge = window.controlFallas.onInvalidation(frame => {
      const eventFrame = frame as any;
      void Promise.all(Array.from(this.callbacks, callback => Promise.resolve(callback(eventFrame))))
        .then(() => window.controlFallas.invoke('realtime.applied', { eventId: eventFrame?.eventId }));
    });
  }

  subscribe(_channel: string, callback: EventCallback): () => void {
    this.callbacks.add(callback);
    return () => this.callbacks.delete(callback);
  }
  cleanup(): void { this.callbacks.clear(); this.unsubscribeBridge(); }
}

let client: RealtimeClient | null = null;
export function getRealtimeClient(): RealtimeClient { return client ??= new RealtimeClient(); }
