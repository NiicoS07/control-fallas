import { contextBridge, ipcRenderer } from 'electron';

// Exponer API segura al renderer process
contextBridge.exposeInMainWorld('electronAPI', {
  // Store operations
  store: {
    set: (key: string, value: any) => ipcRenderer.invoke('store:set', key, value),
    get: (key: string) => ipcRenderer.invoke('store:get', key),
    delete: (key: string) => ipcRenderer.invoke('store:delete', key),
    clear: () => ipcRenderer.invoke('store:clear'),
  },
});

// Declaración de tipos para TypeScript
export interface ElectronAPI {
  store: {
    set: (key: string, value: any) => Promise<boolean>;
    get: (key: string) => Promise<any>;
    delete: (key: string) => Promise<boolean>;
    clear: () => Promise<boolean>;
  };
}

declare global {
  interface Window {
    electronAPI: ElectronAPI;
  }
}
