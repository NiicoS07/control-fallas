import { app, BrowserWindow, ipcMain } from 'electron';
import * as path from 'path';
import Store from 'electron-store';

// Configurar store para persistencia
const store = new Store();

let mainWindow: BrowserWindow | null = null;

function createWindow() {
  const iconPath = app.isPackaged
    ? path.join(process.resourcesPath, 'icon.ico')
    : path.join(__dirname, '../../public/icon.ico');

  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 800,
    minHeight: 600,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.js'),
    },
    show: false, // No mostrar hasta que esté listo
    backgroundColor: '#f9fafb', // Mismo color que la web
    titleBarStyle: 'default',
    autoHideMenuBar: true,
    resizable: true,
    icon: iconPath,
  });

  // En desarrollo, cargar desde webpack dev server
  console.log('NODE_ENV:', process.env.NODE_ENV);
  const isDevelopment = process.env.NODE_ENV === 'development' || !app.isPackaged;

  if (isDevelopment) {
    console.log('Modo desarrollo: cargando desde http://localhost:3001');
    mainWindow.loadURL('http://localhost:3001');
  } else {
    console.log('Modo producción: cargando desde archivo local');
    // En producción, cargar el HTML compilado
    mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'));
  }

  mainWindow.webContents.on('did-fail-load', (_event, errorCode, errorDescription) => {
    console.error('Fallo al cargar renderer', { errorCode, errorDescription });
  });

  // Mostrar ventana cuando esté lista
  mainWindow.once('ready-to-show', () => {
    mainWindow?.show();
    mainWindow?.maximize();
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

// Inicializar app
app.whenReady().then(() => {
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

// Cerrar cuando todas las ventanas estén cerradas (excepto en macOS)
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

// IPC Handlers para comunicación con el renderer

// Guardar sesión
ipcMain.handle('store:set', (event, key: string, value: any) => {
  store.set(key, value);
  return true;
});

// Obtener sesión
ipcMain.handle('store:get', (event, key: string) => {
  return store.get(key);
});

// Eliminar sesión
ipcMain.handle('store:delete', (event, key: string) => {
  store.delete(key);
  return true;
});

// Limpiar todo el store
ipcMain.handle('store:clear', () => {
  store.clear();
  return true;
});
