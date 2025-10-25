# Guía del Monorepo - Control de Fallas

Este documento explica la estructura del monorepo y cómo trabajar con múltiples aplicaciones.

## 🏗️ Arquitectura

### Decisión: ¿Por qué Monorepo?

1. **Código compartido**: Web y Desktop comparten validaciones RUT/teléfono en TypeScript
2. **Mismo backend**: Todas las apps consumen la misma API REST de Next.js
3. **Un solo schema**: Prisma centralizado para todas las plataformas
4. **Versionado unificado**: Un commit puede actualizar web, desktop y shared simultáneamente
5. **Más profesional**: Demuestra arquitectura empresarial para tu portafolio

### Estructura

```
control-fallas/
├── apps/                    # Aplicaciones
│   ├── web/                # Next.js (TypeScript)
│   ├── desktop/            # Electron (TypeScript) - Comparte código con web
│   └── mobile/             # Flutter (Dart) - Consume misma API
│
├── packages/               # Código compartido
│   └── shared/            # Solo para web + desktop (TypeScript)
│       ├── validations/   # RUT, teléfono
│       ├── types/         # Tipos de Prisma (futuro)
│       └── utils/         # Utilidades (futuro)
│
├── prisma/                # Base de datos compartida
│   ├── schema.prisma     # Único schema para todas las apps
│   └── seed.ts           # Datos iniciales
│
├── .env                  # Variables de entorno (raíz)
└── package.json          # Workspace manager
```

## 🔄 Flujo de Datos

```
┌─────────────┐
│   Flutter   │ (Dart - API REST)
│   Mobile    │────────┐
└─────────────┘        │
                       ├──→ Next.js API ──→ PostgreSQL
┌─────────────┐        │         ↑
│  Electron   │        │         │
│  Desktop    │────────┘         │
└─────────────┘                  │
       ↓                         │
┌─────────────┐                  │
│   Shared    │ ← TypeScript ────┤
│  Validations│                  │
└─────────────┘                  │
       ↑                         │
┌─────────────┐                  │
│   Next.js   │──────────────────┘
│     Web     │
└─────────────┘
```

## 📦 Gestión de Paquetes

### npm Workspaces

Este monorepo usa **npm workspaces** (nativo de npm 7+):

```json
{
  "workspaces": [
    "apps/*",
    "packages/*"
  ]
}
```

**Ventajas**:
- ✅ Sin herramientas adicionales (viene con npm)
- ✅ Hoisting automático de dependencias
- ✅ Symlinks entre paquetes locales
- ✅ Un solo `node_modules` en raíz

### Comandos

```bash
# Instalar todo
npm install

# Instalar en workspace específico
npm install react --workspace=apps/web
npm install electron --workspace=apps/desktop

# Ejecutar script en workspace
npm run dev --workspace=apps/web
npm run build --workspace=apps/desktop

# Ejecutar en todos los workspaces
npm run test --workspaces
```

## 🎯 Aplicaciones

### 1. Web (apps/web)

**Tecnología**: Next.js 14 + TypeScript

**Propósito**:
- Panel administrativo
- Gestión de usuarios, equipos, laboratorios
- Para ADMIN y SOPORTE_TECNICO

**Desarrollo**:
```bash
npm run dev:web
```

**Build**:
```bash
npm run build:web
```

**Características**:
- SSR (Server-Side Rendering)
- NextAuth autenticación
- Prisma ORM
- Tailwind + Flowbite UI

---

### 2. Desktop (apps/desktop) - Próximamente

**Tecnología**: Electron + React + TypeScript

**Propósito**:
- App para docentes
- Login con CredencialDocente
- Registro de fallas offline-first
- Sincronización con servidor

**Desarrollo** (futuro):
```bash
npm run dev:desktop
```

**Características planeadas**:
- Offline-first con SQLite local
- Sync con API cuando haya internet
- Autenticación con CredencialDocente
- Uso de `@control-fallas/shared` para validaciones

---

### 3. Mobile (apps/mobile) - Próximamente

**Tecnología**: Flutter + Dart

**Propósito**:
- App móvil para estudiantes/docentes
- Escaneo QR de equipos
- Consulta de estado de equipos
- Notificaciones

**Desarrollo** (futuro):
```bash
cd apps/mobile
flutter run
```

**Características planeadas**:
- Escaneo QR con cámara
- API REST client en Dart
- Push notifications
- Validaciones Dart (duplicadas de TS)

## 🔧 Paquete Compartido

### packages/shared

**Propósito**: Código reutilizable entre `apps/web` y `apps/desktop`

**Contenido actual**:
```
packages/shared/
├── validations/
│   ├── rut.ts          # Validación RUT chileno (módulo 11)
│   └── telefono.ts     # Validación teléfono +56 9
├── index.ts            # Exports
├── package.json
└── tsconfig.json
```

**Uso en apps**:
```typescript
// En apps/web o apps/desktop
import { validateRut, formatRutInput } from '@control-fallas/shared';

const esValido = validateRut('12.345.678-9'); // true
```

**Expansión futura**:
```typescript
// packages/shared/types/usuario.ts
export type Usuario = { ... };

// packages/shared/utils/fecha.ts
export const formatearFecha = (date: Date) => { ... };

// packages/shared/api-client/index.ts
export class ApiClient { ... }
```

## 🗄️ Base de Datos Compartida

### Prisma en la Raíz

El schema de Prisma está en la **raíz** y es compartido por todas las apps:

```
prisma/
├── schema.prisma    # Único schema
└── seed.ts          # Seed inicial
```

**Apps apuntan al schema raíz**:

```json
// apps/web/package.json
{
  "scripts": {
    "postinstall": "prisma generate --schema=../../prisma/schema.prisma"
  }
}
```

**Ventajas**:
- ✅ Un solo punto de verdad
- ✅ Migraciones centralizadas
- ✅ Tipos Prisma compartidos

**Comandos**:
```bash
# Desde raíz
npx prisma generate
npx prisma db push
npx prisma studio
npm run seed
```

## 🚀 Desarrollo

### Flujo de Trabajo Típico

1. **Iniciar proyecto**:
```bash
npm install
npm run dev:web
```

2. **Agregar validación compartida**:
```bash
# Editar packages/shared/validations/email.ts
# Exportar en packages/shared/index.ts
# Usar en apps/web/ o apps/desktop/
```

3. **Actualizar schema**:
```bash
# Editar prisma/schema.prisma
npx prisma db push
# Reiniciar apps para que vean nuevos tipos
```

4. **Agregar dependencia**:
```bash
# En web
npm install zod --workspace=apps/web

# En desktop
npm install electron --workspace=apps/desktop

# En shared
npm install validator --workspace=packages/shared
```

### Hot Reload

- **Web**: ✅ Next.js tiene hot reload automático
- **Desktop**: ✅ Electron con `electron-reload` (cuando se implemente)
- **Shared**: ✅ Cambios en shared se reflejan automáticamente (symlinks)

## 🧪 Testing (Futuro)

### Estructura de Tests

```
packages/shared/
├── validations/
│   ├── rut.ts
│   └── rut.test.ts     # Tests unitarios

apps/web/
└── __tests__/
    ├── unit/           # Tests unitarios
    ├── integration/    # Tests de integración
    └── e2e/            # Tests end-to-end
```

### Comandos (futuro):
```bash
# Test todo
npm test --workspaces

# Test solo shared
npm test --workspace=packages/shared

# Test solo web
npm test --workspace=apps/web
```

## 📱 Estrategias por Plataforma

### Web ↔ Desktop (TypeScript)

**Comparten código directamente**:
- ✅ Validaciones
- ✅ Tipos
- ✅ Utilidades
- ✅ Cliente API (futuro)

**Importan desde**:
```typescript
import { ... } from '@control-fallas/shared';
```

---

### Backend → Mobile (Dart)

**No comparten código**, pero sí:
- ✅ Misma API REST
- ✅ Mismo esquema de datos
- ✅ Misma lógica de negocio (en backend)

**Estrategia**:
1. Duplicar validaciones en Dart (copiar lógica)
2. Generar cliente API Dart desde OpenAPI
3. Mantener consistencia manualmente

**Ejemplo**:
```dart
// apps/mobile/lib/validations/rut.dart
bool validateRut(String rut) {
  // Misma lógica que TS pero en Dart
  // ...
}
```

## 🚢 Despliegue

### Web (Vercel)

```bash
# Vercel detecta automáticamente apps/web/
npm run build:web
```

**Configuración Vercel**:
```json
{
  "buildCommand": "npm run build:web",
  "outputDirectory": "apps/web/.next",
  "installCommand": "npm install"
}
```

---

### Desktop (Electron Forge)

```bash
# Build para Windows, Mac, Linux
npm run build:desktop
```

**Distribución**:
- Windows: `.exe` installer
- macOS: `.dmg` disk image
- Linux: `.AppImage` o `.deb`

---

### Mobile (Flutter)

```bash
# Android
cd apps/mobile
flutter build apk

# iOS
flutter build ios
```

## 🔐 Variables de Entorno

### Compartidas (Raíz)

```env
# .env (raíz)
DATABASE_URL="..."
NEXTAUTH_URL="..."
NEXTAUTH_SECRET="..."
```

**Todas las apps leen desde raíz**.

### Específicas por App

```env
# apps/desktop/.env.local
ELECTRON_ENABLE_LOGGING=true

# apps/mobile/.env
FLUTTER_ENV=development
```

## 📊 Comparación: Antes vs Después

### Antes (Proyecto Simple)

```
control-fallas/
├── src/
├── prisma/
├── public/
└── package.json
```

**Limitaciones**:
- ❌ No preparado para desktop
- ❌ Código no reutilizable
- ❌ Difícil agregar nuevas plataformas

### Después (Monorepo)

```
control-fallas/
├── apps/
│   ├── web/
│   ├── desktop/
│   └── mobile/
├── packages/shared/
└── prisma/
```

**Ventajas**:
- ✅ Código compartido TS entre web/desktop
- ✅ Prisma centralizado
- ✅ Fácil agregar nuevas apps
- ✅ Arquitectura profesional

## 🎓 Recursos

- [npm workspaces docs](https://docs.npmjs.com/cli/v7/using-npm/workspaces)
- [Monorepo best practices](https://monorepo.tools/)
- [Electron docs](https://www.electronjs.org/docs)
- [Flutter architecture](https://docs.flutter.dev/resources/architectural-overview)

---

**Nota**: Este monorepo fue diseñado específicamente para el proyecto universitario de INACAP, balanceando simplicidad (npm workspaces) con escalabilidad (3 plataformas).
