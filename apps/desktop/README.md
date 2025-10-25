# Control de Fallas - Aplicación de Escritorio (Electron)

Aplicación de escritorio para profesores para registrar fallas de equipos.

## 🏗️ Tecnologías

- **Electron**: Framework para apps de escritorio
- **React**: UI library
- **TypeScript**: Type safety
- **Webpack**: Module bundler
- **electron-store**: Persistencia local de sesión

## 🚀 Desarrollo

```bash
# Desde la raíz del monorepo
npm run dev:desktop

# O desde apps/desktop
npm run dev
```

Esto abrirá:
1. **Webpack Dev Server** en `http://localhost:3001` (renderer process)
2. **Electron** que carga el dev server

## 📦 Build

```bash
# Desde la raíz
npm run build:desktop

# Generar instalador
cd apps/desktop
npm run package
```

Esto genera:
- **Windows**: `control-fallas-setup-1.0.0.exe`
- **macOS**: `control-fallas-1.0.0.dmg`
- **Linux**: `control-fallas-1.0.0.AppImage`

## 🔐 Autenticación

La app se conecta a la API de Next.js para autenticar:
- **Desarrollo**: `http://localhost:3000/api/auth/*`
- **Producción**: `https://control-fallas.vercel.app/api/auth/*`

La sesión se guarda localmente usando `electron-store` y persiste hasta que el usuario cierre sesión.

## 📁 Estructura

```
apps/desktop/
├── src/
│   ├── main/               # Electron main process
│   │   ├── main.ts        # Entrada principal
│   │   └── preload.ts     # Bridge seguro
│   └── renderer/          # React app
│       ├── screens/       # Pantallas
│       ├── components/    # Componentes compartidos
│       ├── styles/        # Estilos CSS
│       ├── App.tsx        # Componente raíz
│       └── index.tsx      # Entrada React
├── public/                # Assets estáticos
└── webpack.*.config.js    # Configuración de build
```

## 🎨 Estilos

Los estilos replican el diseño de la web (Tailwind-like) pero con CSS vanilla para evitar dependencias pesadas.

## 🔄 Sincronización

La app requiere conexión WiFi constante para comunicarse con la API de Next.js.

## 📝 Próximas Features

- [ ] Registro de fallas offline (guardar localmente)
- [ ] Sincronización automática cuando hay conexión
- [ ] Notificaciones de escritorio
- [ ] Auto-updates
