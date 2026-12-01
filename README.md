<picture>
  <source media="(prefers-color-scheme: dark)" srcset="apps/web/public/brand/imagotipo/imagotipo-sobre-oscuro.svg">
  <img src="apps/web/public/brand/imagotipo/imagotipo-original.svg" alt="Control de Fallas" width="340">
</picture>

# Control de Fallas

**Gestión de incidencias, solicitudes y mantenciones para laboratorios de instituciones educativas.**

Proyecto de título desarrollado por **Nicolás Esparza** en el contexto académico de INACAP. Integra una plataforma web de administración, una aplicación de escritorio para reportar incidencias y una aplicación móvil para el trabajo de soporte técnico. Su arquitectura permite gestionar varias instituciones con datos, permisos e identidad visual propios.

[Funcionalidades](#funcionalidades) · [Arquitectura](#arquitectura) · [Decisiones técnicas](#decisiones-técnicas) · [Desarrollo local](#desarrollo-local) · [Pruebas](#pruebas) · [Documentación](#documentación)

## El problema

Un reporte de falla necesita algo más que una descripción: debe identificar el equipo, conservar su ubicación, llegar al personal correcto y mantener informadas a las personas involucradas. Cuando ese seguimiento se reparte entre mensajes y registros aislados, resulta difícil conocer el estado de los laboratorios y reconstruir el trabajo realizado.

Control de Fallas reúne ese proceso en un mismo sistema: desde el reporte del docente hasta la atención de soporte, el registro de mantenciones y la consulta del historial.

## Aplicaciones

| Aplicación | Usuarios principales | Responsabilidad |
| --- | --- | --- |
| **Web** | Administración y soporte técnico | Inventario, usuarios, espacios, tickets, mantenciones, estadísticas y configuración institucional. |
| **Escritorio** | Docentes mediante credenciales de laboratorio | Seleccionar equipos en el plano, reportar fallas o solicitudes, consultar su evolución y conversar con soporte. |
| **Móvil** | Soporte técnico | Escanear QR, localizar equipos, atender tickets, registrar trabajo y recibir notificaciones. |
| **Plataforma** | Superadministración | Administrar instituciones, su ciclo de vida, identidad visual y cuotas. Forma parte de la aplicación web. |

Las tres aplicaciones están implementadas. El escritorio se distribuye mediante un instalador de Windows; la aplicación Flutter incluye proyectos para Android e iOS. La compilación y firma de cada plataforma requieren sus herramientas correspondientes.

## Funcionalidades

- **Inventario y ubicación:** equipos, catálogos, pisos, laboratorios y aulas; planos para consultar su distribución y estado.
- **Tickets:** reportes de falla y solicitudes, equipos afectados, asignación a soporte, seguimiento, cancelación y reapertura según permisos y estado.
- **Comunicación:** comentarios entre docentes y soporte, eventos de actualización y notificaciones push móviles mediante FCM.
- **Mantenciones:** programación de trabajos, registro de ejecución e historial por equipo y espacio.
- **Identificación por QR:** generación de etiquetas PDF y consulta del equipo desde el escáner móvil.
- **Administración:** usuarios, credenciales por laboratorio, perfil, preferencias y gestión de sesiones.
- **Estadísticas y reportes:** vistas por tipo de trabajo, exportaciones y plantillas configurables.
- **Personalización institucional:** logotipo, colores, correos y plantillas de reportes.

## Arquitectura

El repositorio organiza los clientes, la API y los servicios de tiempo real como un monorepo. La API REST concentra las reglas de negocio y utiliza PostgreSQL como fuente de verdad.

![Arquitectura por capas de Control de Fallas: presentación, lógica de negocio, persistencia, seguridad, auditoría, servicios externos e infraestructura](docs/assets/arquitectura.svg)

### Consistencia y tiempo real

Una operación de negocio guarda sus cambios y los eventos correspondientes en una misma transacción. El worker procesa la bandeja de salida persistente, gestiona entregas y reintenta fallos transitorios. Socket.IO avisa a los clientes qué información deben refrescar; los datos vigentes se consultan en la API.

El diseño combina claves de idempotencia, versiones de agregados y deduplicación de eventos para manejar reintentos y concurrencia. Las notificaciones no sustituyen las validaciones del servidor.

### Aislamiento entre instituciones

El contexto institucional se obtiene de la identidad autenticada. Las consultas y autorizaciones se acotan por institución, el modelo incorpora relaciones compuestas con `tenantId` y las salas de tiempo real también se separan por institución. Los controles de suspensión y revocación se aplican tanto a las sesiones como a las conexiones.

### Despliegue

El despliegue actual utiliza una máquina virtual de Azure con Docker Compose: Nginx, aplicación Next.js, worker y PostgreSQL. La web y el tiempo real comparten el mismo origen mediante el proxy inverso.

Actualmente el reparto de sockets vive en un único proceso del worker. Ejecutar varias instancias requiere coordinar la difusión entre procesos mediante un adaptador compartido; la existencia de un outbox persistente no resuelve por sí sola esa parte del escalado.

## Decisiones técnicas

| Tecnología | Función en el proyecto | Aporte al diseño |
| --- | --- | --- |
| **Next.js 14, React y TypeScript** | Web y API REST | Mantener la interfaz administrativa y los endpoints en una misma aplicación, con contratos tipados. |
| **PostgreSQL y Prisma 6** | Persistencia, transacciones y migraciones | Representar las relaciones del dominio y conservar cambios y eventos de forma atómica. |
| **Socket.IO y Node.js** | Conexiones y despacho de eventos | Mantener un servicio persistente con salas autorizadas y reconexión de clientes. |
| **Electron 28 y React** | Aplicación de escritorio | Reutilizar componentes y utilidades TypeScript, con operaciones privilegiadas en el proceso principal y acceso desde la interfaz mediante IPC. |
| **Flutter y Dart** | Aplicación móvil | Compartir interfaz y lógica entre Android e iOS e integrar cámara, QR y almacenamiento seguro. |
| **NextAuth.js 4 y autenticación propia para clientes** | Identidad y sesiones | Integrar la sesión web con controles de autorización, renovación y revocación del sistema. |
| **Tailwind CSS y Radix UI** | Interfaz web | Construir pantallas, controles y diálogos consistentes. |
| **Nodemailer y React Email** | Correo transaccional | Enviar activaciones y recuperación de acceso mediante Gmail SMTP con plantillas HTML. |
| **Firebase Cloud Messaging** | Notificaciones móviles | Entregar push; la sincronización de negocio utiliza Socket.IO, no Firestore. |
| **Docker Compose y Nginx** | Infraestructura | Separar servicios y exponer HTTP y WebSocket bajo un mismo origen. |

## Organización del repositorio

```text
apps/
  web/                  Interfaz web, API REST y pruebas
  desktop/              Electron: proceso principal, preload e interfaz React
  mobile_flutter/       Aplicación Flutter para soporte técnico
  realtime-worker/      Socket.IO, outbox, entregas y notificaciones push
packages/
  shared/               Validaciones, tipos y utilidades compartidas
  realtime-server/      Aislamiento institucional, autorización y lógica del servidor
prisma/
  schema.prisma         Modelo relacional
  migrations/           Evolución versionada de la base de datos
acceptance/             Verificación de contratos, aislamiento y pruebas de carga
nginx/                  Proxy inverso para desarrollo y despliegue
docs/                   Documentación funcional y técnica
```

## Desarrollo local

### Requisitos

- Node.js 20 y npm.
- PostgreSQL 16 en una base de desarrollo independiente.
- Docker para ejecutar PostgreSQL y el proxy local si se utiliza esa configuración.
- Flutter y las herramientas Android/iOS para trabajar en la aplicación móvil.
- Credenciales propias de correo y Firebase únicamente para las integraciones que se vayan a utilizar.

### Preparación

```bash
git clone https://github.com/NiicoS07/control-fallas.git
cd control-fallas
npm ci
cp .env.example .env
```

Completa `.env` con tu conexión local y valores propios. Después crea `apps/web/.env.local` con la misma configuración de base de datos y autenticación. Ambos archivos deben permanecer fuera de Git.

Configura estas variables según los componentes que vayas a ejecutar:

| Grupo | Variables |
| --- | --- |
| Datos y sesión | `DATABASE_URL`, `NEXTAUTH_URL`, `NEXTAUTH_SECRET` |
| Protección de tokens y correo | `AUTH_TOKEN_HMAC_SECRET`, `AUTH_MAIL_ENCRYPTION_KEY` |
| Correo actual | `GMAIL_USER`, `GMAIL_APP_PASSWORD` |
| Tiempo real | `NEXT_PUBLIC_REALTIME_PROVIDER`, `NEXT_PUBLIC_WS_URL`, `CF_INTERNAL_EVENT_KEYS`, `WS_PORT` |
| Push del worker | `FIREBASE_SERVICE_ACCOUNT_KEY` o sus campos separados; `PUSH_DEVICE_ENCRYPTION_KEY`, `PUSH_DEVICE_DEDUPE_KEY` |
| Administrador de desarrollo | Variables `ADMIN_*` del seed, con una contraseña propia |

Genera secretos distintos para cada propósito, por ejemplo con `openssl rand -base64 32`. No reutilices credenciales de producción ni contraseñas de ejemplo. Las variables de correo son necesarias al cargar el módulo de envío fuera de los tests; FCM solo es necesario para probar push.

Con `DATABASE_URL` apuntando exclusivamente a la base de desarrollo:

```bash
# Carga explícita del archivo de desarrollo, con sintaxis válida de shell.
set -a
. ./.env
set +a

npx prisma generate
npx prisma migrate deploy
npm run seed
```

El seed recibe la configuración exportada por el proceso; no carga un archivo de entorno de forma implícita. Exige `ADMIN_PASSWORD` antes de conectarse y valida la política de contraseñas del sistema. No imprime la clave ni cambia la credencial de un administrador existente. Escribe datos y crea el administrador inicial: define sus valores antes de ejecutarlo.

La reconciliación de demostración exige `NODE_ENV=development`, `CF_ENVIRONMENT_NAME=development`, `ALLOW_DEMO_RECONCILIATION=1` y una `DEMO_PASSWORD` válida. Solo acepta PostgreSQL en loopback con una base `cf_demo_*`, sin parámetros adicionales y fuera del puerto 5433. Puede restablecer las claves de cuentas ADMIN/SOPORTE de demostración; no crea ni modifica superadministradores. No la utilices para preparar un entorno real. Las bases descartables de demostración creadas con los correos de versiones anteriores deben recrearse antes de ejecutar esta versión: no se migran ni se reasignan cuentas existentes por RUT de forma automática.

### Web y tiempo real

La configuración local documentada usa Nginx en **3000**, Next.js en **3001** y el worker en **3002**. Configura las URL públicas locales con el origen del proxy, por ejemplo `http://localhost:3000`.

```bash
# Terminal 1 · aplicación web
npm run dev --workspace=apps/web -- --hostname 0.0.0.0 --port 3001
```

```bash
# Terminal 2 · worker con el entorno de la web
cd apps/realtime-worker
set -a
. ../web/.env.local
set +a
WS_PORT=3002 npm run dev
```

Publica `nginx/dev-local.conf` como configuración de Nginx. Los comandos y condiciones de esta topología están explicados en [Tiempo real local](docs/desarrollo-local-tiempo-real.md). Abrir solo Next.js permite trabajar con la interfaz, pero no sustituye el proxy WebSocket.

### Clientes

```bash
# Escritorio · con el servidor local seleccionado
CONTROL_FALLAS_API_URL=http://localhost:3000 npm run dev:desktop
```

```bash
# Móvil
cd apps/mobile_flutter
flutter pub get
flutter run
```

En móvil selecciona tu servidor de desarrollo en la configuración del acceso. En un teléfono físico usa la dirección de tu equipo en la red local; `localhost` identifica al propio teléfono. Para probar push se requiere configurar un proyecto Firebase propio.

## Pruebas

El repositorio contiene pruebas unitarias, de integración y de contratos para autenticación, aislamiento institucional, tickets, concurrencia, idempotencia, tiempo real y notificaciones, además de pruebas Flutter y un orquestador de carga con k6.

Ejemplos de comprobaciones sin base de datos:

```bash
npm run typecheck --workspace=apps/web
npm run test:uuid --workspace=apps/web
npm run test:fechas --workspace=apps/web
npm run test:tablero-filtros --workspace=apps/web
npm run test --workspace=apps/desktop
```

```bash
cd apps/mobile_flutter
flutter analyze
flutter test
```

Las protecciones de los scripts tienen comprobaciones específicas:

```bash
npm run test:script-safety
npm run test:script-safety:integration
# Alternativa si se utiliza Podman:
CF_TEST_CONTAINER_RUNTIME=podman npm run test:script-safety:integration
```

La prueba de integración crea y elimina su propio PostgreSQL 16, con contraseña, base y puerto aleatorios. No utiliza el `DATABASE_URL` del entorno.

Las pruebas de integración que escriben datos deben ejecutarse con PostgreSQL efímero y migrado, variables de test y credenciales independientes. No apuntes una suite a la base personal o de producción. Consulta los scripts de cada workspace y los requisitos de cada prueba; no existe un único `npm test` raíz que ejecute todas las aplicaciones.

Las herramientas de aceptación y carga están en [`acceptance/`](acceptance/). Los resultados dependen del entorno y de los escenarios: no se presentan como garantías generales de capacidad.

## Documentación

- [Desarrollo local y entrega de eventos](docs/desarrollo-local-tiempo-real.md).
- [Credenciales por laboratorio](docs/credencial-por-laboratorio.md).
- [Sesiones activas](docs/sesiones-activas.md) y [recuperación de sesión](docs/auth-renew-recovery.md).
- [Mantenciones programadas](docs/mantenciones-programadas.md).
- [Plantillas de QR](docs/qr-plantillas.md) y [correos HTML](docs/correos-html.md).
- [Estadísticas por tipo de trabajo](docs/estadisticas-switch.md).

## Contacto de seguridad del despliegue

El contacto de `/.well-known/security.txt` se configura fuera de Git. Si deseas publicarlo, crea `nginx/www/.well-known/security.txt` con tu URI de contacto y una fecha `Expires` vigente. Ese archivo está ignorado por Git; Nginx lo sirve directamente desde el volumen público existente, sin requerir autenticación ni reconstruir la web. Si no existe, el endpoint responde 404. No se publica una dirección personal predeterminada.

## Alcance y uso del código

Este repositorio presenta Control de Fallas como proyecto académico y de portafolio, desarrollado con asistencia de herramientas de inteligencia artificial bajo la dirección de Nicolás Esparza. Su publicación no concede permisos adicionales de reutilización. Las dependencias y materiales de terceros conservan sus respectivas licencias.

Este repositorio presenta una implementación académica y su evolución técnica. No incluye cuentas públicas de demostración, credenciales de infraestructura ni datos de producción para ejecutar el sistema.

La identidad visual institucional presente en el proyecto corresponde a su contexto académico; no implica un producto oficial ni una autorización de uso de marcas por terceros.

Los manifiestos de paquetes contienen declaraciones de licencia distintas y actualmente no hay una licencia unificada en la raíz. Antes de reutilizar o redistribuir el proyecto, solicita al autor las condiciones aplicables.

**Autor:** [Nicolás Esparza](https://github.com/NiicoS07).
