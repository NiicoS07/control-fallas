# Control de Fallas - Monorepo

Sistema integral de Control de Fallas para INACAP, con soporte multiplataforma (Web, Desktop, Mobile).

## 📁 Estructura del Proyecto

```
control-fallas/
├── apps/
│   ├── web/              # Aplicación Web (Next.js)
│   ├── desktop/          # Aplicación de Escritorio (Electron) - Por implementar
│   └── mobile/           # Aplicación Móvil (Flutter) - Por implementar
├── packages/
│   └── shared/           # Código compartido (TypeScript)
│       ├── validations/  # Validaciones RUT, teléfono, etc.
│       ├── types/        # Tipos TypeScript compartidos
│       └── utils/        # Utilidades compartidas
├── prisma/
│   ├── schema.prisma     # Schema de base de datos (compartido)
│   └── seed.ts           # Seed inicial
├── .env                  # Variables de entorno
├── .env.example          # Ejemplo de variables de entorno
└── package.json          # Workspace raíz
```

## 🚀 Inicio Rápido

### Instalación

```bash
# Instalar todas las dependencias (raíz + workspaces)
npm install

# O alternativamente
npm run install:all
```

### Scripts Disponibles

#### Aplicación Web (Next.js)

```bash
# Desarrollo
npm run dev:web

# Build producción
npm run build:web

# Iniciar servidor producción
npm run start:web
```

#### Base de Datos (Prisma)

```bash
# Generar cliente Prisma
npx prisma generate

# Migración local
npm run migrate:local

# Seed inicial (crear admin)
npm run seed

# Abrir Prisma Studio
npx prisma studio
```

#### Aplicación Desktop (Electron) - Próximamente

```bash
# Desarrollo
npm run dev:desktop

# Build
npm run build:desktop
```

## 📦 Workspaces

Este proyecto usa **npm workspaces** para manejar el monorepo:

- `apps/web`: Aplicación Next.js
- `apps/desktop`: Aplicación Electron (próximamente)
- `packages/shared`: Código compartido entre web y desktop

### Agregar Dependencias

```bash
# Dependencia en la raíz (compartida)
npm install <paquete>

# Dependencia específica en web
npm install <paquete> --workspace=apps/web

# Dependencia específica en desktop
npm install <paquete> --workspace=apps/desktop

# Dependencia en shared
npm install <paquete> --workspace=packages/shared
```

## 🔧 Paquete Compartido (@control-fallas/shared)

El paquete `packages/shared` contiene código reutilizable entre web y desktop:

### Validaciones

```typescript
import { validateRut, formatRutInput, parseRut } from '@control-fallas/shared';
import { validatePhone, formatPhoneInput, parsePhone } from '@control-fallas/shared';

// Validar RUT chileno
const esValido = validateRut('12.345.678-9'); // true/false

// Validar teléfono chileno
const esValidoTel = validatePhone('912345678'); // true/false
```

### Estructura del Shared Package

```
packages/shared/
├── validations/
│   ├── rut.ts         # Validación RUT (módulo 11)
│   └── telefono.ts    # Validación teléfono chileno
├── types/             # Tipos compartidos (futuro)
├── utils/             # Utilidades compartidas (futuro)
├── index.ts           # Exportaciones principales
├── package.json
└── tsconfig.json
```

## 🗄️ Base de Datos

### Modelos Principales

- **Usuario**: Admin y Soporte Técnico (web)
- **CredencialDocente**: Credenciales para app desktop
- **Equipo**: Equipos de laboratorio/aula
- **Laboratorio** y **Aula**: Ubicaciones
- **TipoEquipo**, **Marca**, **Modelo**: Catálogos

### Configuración

```bash
# 1. Configurar .env
cp .env.example .env
# Editar DATABASE_URL y otras variables

# 2. Aplicar schema
npx prisma db push

# 3. Crear primer admin
npm run seed
```

## 🔐 Autenticación

### NextAuth.js v5

- **Email/Password**: Login estándar
- **Roles**: ADMIN, SOPORTE_TECNICO
- **Activación por email**: Resend
- **Reset de contraseña**: Tokens temporales

### Flujos

1. Admin crea usuario → Se envía email de activación
2. Usuario activa cuenta → Establece contraseña
3. Usuario puede iniciar sesión
4. "Olvidé contraseña" → Email con token de reset

## 🎨 Tecnologías

### Web (apps/web)

- **Framework**: Next.js 14 (App Router)
- **UI**: Tailwind CSS + Flowbite
- **Auth**: NextAuth.js v5
- **ORM**: Prisma
- **Email**: Resend + React Email
- **Validaciones**: Zod + custom validators
- **Icons**: Lucide React
- **Real-time**: Firebase (opcional)

### Desktop (apps/desktop) - Próximamente

- **Framework**: Electron.js
- **UI**: React + Tailwind
- **Compartido**: `@control-fallas/shared`

### Mobile (apps/mobile) - Próximamente

- **Framework**: Flutter
- **Language**: Dart
- **API**: REST (mismos endpoints que web)

## 📱 Aplicaciones

### Web (`apps/web`)

**URL**: http://localhost:3000

**Características**:
- Panel de administración
- Gestión de usuarios
- Gestión de credenciales docente
- Gestión de equipos, laboratorios, aulas
- Sistema de QR
- Historial de cambios

### Desktop (`apps/desktop`) - Por Implementar

**Características planeadas**:
- Login con credenciales docente
- Registro de fallas
- Consulta de equipos
- Offline-first

### Mobile (`apps/mobile`) - Por Implementar

**Características planeadas**:
- Escaneo QR
- Consulta de equipos
- Notificaciones de alertas
- Vista de pisos/laboratorios

## 🧪 Testing

```bash
# Tests unitarios (futuro)
npm test

# Tests e2e (futuro)
npm run test:e2e
```

## 🚢 Despliegue

### Web (Vercel recomendado)

```bash
# Build
npm run build:web

# Variables de entorno requeridas en Vercel:
# - DATABASE_URL
# - NEXTAUTH_URL
# - NEXTAUTH_SECRET
# - RESEND_API_KEY
# - EMAIL_FROM
# - FIREBASE_* (si usas Firebase)
```

### Desktop

```bash
# Build para distribución (futuro)
npm run build:desktop
```

## 📝 Variables de Entorno

Ver `.env.example` para todas las variables disponibles.

### Principales

```env
# Database
DATABASE_URL="postgresql://..."

# NextAuth
NEXTAUTH_URL="http://localhost:3000"
NEXTAUTH_SECRET="..."

# Email
RESEND_API_KEY="re_..."
EMAIL_FROM="onboarding@resend.dev"

# Admin inicial
ADMIN_EMAIL="admin@sistema.com"
ADMIN_PASSWORD="Admin123!"
ADMIN_NOMBRE="Admin"
ADMIN_APELLIDO="Sistema"
ADMIN_RUT="12345678-9"
ADMIN_TELEFONO="912345678"
```

## 🤝 Contribuir

1. Fork el proyecto
2. Crea tu rama (`git checkout -b feature/AmazingFeature`)
3. Commit tus cambios (`git commit -m 'Add some AmazingFeature'`)
4. Push a la rama (`git push origin feature/AmazingFeature`)
5. Abre un Pull Request

## 📄 Licencia

ISC

## 👥 Autores

- Nicolás Esparza

---

**Nota**: Este es un proyecto universitario para INACAP.
