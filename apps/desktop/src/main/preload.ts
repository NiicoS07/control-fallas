import { contextBridge, ipcRenderer } from 'electron';

const operations = new Set(['system.health', 'auth.desktopLogin', 'auth.session', 'auth.logout', 'catalog.failureTypes.list', 'lab.desktopDetail', 'lab.detail', 'equipment.detail', 'ticket.listMine', 'ticket.detail', 'ticket.create', 'ticket.edit', 'ticket.cancel', 'ticket.reopen', 'ticket.comment', 'realtime.config.get', 'realtime.status', 'realtime.pending', 'realtime.applied', 'tenant.branding.get', 'config.server.get', 'config.server.check', 'config.server.set']);
function invoke(operationId: string, input: unknown = {}) {
  if (!operations.has(operationId) || !input || typeof input !== 'object' || Array.isArray(input)) return Promise.reject(new Error('INVALID_OPERATION'));
  return ipcRenderer.invoke('control-fallas:invoke', operationId, input);
}

// Exponer API segura al renderer process
contextBridge.exposeInMainWorld('controlFallas', {
  invoke,
  onInvalidation: (listener: (frame: unknown) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, frame: unknown) => listener(frame);
    ipcRenderer.on('control-fallas:invalidation', handler);
    return () => ipcRenderer.removeListener('control-fallas:invalidation', handler);
  },
  onRealtimeStatus: (listener: (status: unknown) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, status: unknown) => listener(status);
    ipcRenderer.on('control-fallas:realtime-status', handler);
    return () => ipcRenderer.removeListener('control-fallas:realtime-status', handler);
  },
  onSessionRevoked: (listener: (reason: 'TENANT_SUSPENDED' | 'REVOKED' | 'SERVER_CHANGED') => void) => {
    const handler = (_event: Electron.IpcRendererEvent, reason: 'TENANT_SUSPENDED' | 'REVOKED' | 'SERVER_CHANGED') => listener(reason);
    ipcRenderer.on('control-fallas:session-revoked', handler);
    return () => ipcRenderer.removeListener('control-fallas:session-revoked', handler);
  },
  onBrandingUpdated: (listener: (snapshot: unknown) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, snapshot: unknown) => listener(snapshot);
    ipcRenderer.on('control-fallas:branding-updated', handler);
    return () => ipcRenderer.removeListener('control-fallas:branding-updated', handler);
  },
});

declare global {
  interface Window {
    controlFallas: {
      invoke(operationId: string, input?: unknown): Promise<unknown>;
      onInvalidation(listener: (frame: unknown) => void): () => void;
      onRealtimeStatus(listener: (status: unknown) => void): () => void;
      onSessionRevoked(listener: (reason: 'TENANT_SUSPENDED' | 'REVOKED' | 'SERVER_CHANGED') => void): () => void;
      onBrandingUpdated(listener: (snapshot: unknown) => void): () => void;
    };
  }
}
