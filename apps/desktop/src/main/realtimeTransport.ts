import type { ManagerOptions, SocketOptions, Socket } from 'socket.io-client';

export const REALTIME_CONFIG_PATH = '/realtime/config';

/** Node main owns transport and token; the renderer's file:// origin is absent. */
export function desktopSocketOptions(currentToken: () => string | undefined): Partial<ManagerOptions & SocketOptions> {
  return {
    path: '/socket.io/',
    transports: ['websocket'],
    reconnection: true,
    reconnectionDelay: 500,
    reconnectionDelayMax: 5000,
    forceNew: true,
    auth: callback => callback({ token: currentToken(), clientKind: 'ELECTRON', contractVersion: 1 }),
  };
}

/** Credentials may join their own lab, never the tenant-wide map/tickets rooms. */
export async function subscribeDesktopLaboratory(socket: Pick<Socket, 'timeout'>, labId: number | null): Promise<void> {
  if (labId === null) return;
  await new Promise<void>((resolve, reject) => {
    socket.timeout(5000).emit('scope.subscribe', {
      schemaVersion: 1,
      requestId: `desktop-lab-${labId}-${Date.now()}`,
      scopeType: 'lab',
      resourceId: String(labId),
    }, (error: unknown, ack: any) => {
      if (error || !ack?.accepted) reject(new Error(ack?.reason ?? 'SCOPE_UNAVAILABLE'));
      else resolve();
    });
  });
}
