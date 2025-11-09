# Configuración de Firebase para Control de Fallas

Esta guía te ayudará a configurar Firebase Cloud Messaging (FCM) para las notificaciones push en la aplicación móvil.

## Prerequisitos

- Cuenta de Google/Firebase
- Proyecto Firebase creado
- Flutter instalado
- Node.js instalado

---

## Paso 1: Configurar Firebase Console

### 1.1 Acceder a Firebase Console

1. Ve a [Firebase Console](https://console.firebase.google.com/)
2. Selecciona tu proyecto `control-fallas-inacap` (o créalo si no existe)

### 1.2 Agregar aplicación Android

1. En la página principal del proyecto, haz clic en el ícono de Android para agregar una app Android
2. Ingresa los siguientes datos:
   - **Nombre del paquete Android**: `com.nico07.controlfallasmobile.mobile_flutter`
   - **Alias de la app** (opcional): Control de Fallas Mobile
   - **Certificado de firma SHA-1** (opcional por ahora)
3. Haz clic en **Registrar app**

### 1.3 Descargar google-services.json

1. Después de registrar la app, descarga el archivo `google-services.json`
2. **IMPORTANTE**: Copia este archivo a:
   ```
   apps/mobile_flutter/android/app/google-services.json
   ```
3. Reemplaza el archivo de plantilla que está actualmente en esa ubicación

---

## Paso 2: Actualizar firebase_options.dart

Después de descargar `google-services.json`, necesitas actualizar el archivo de configuración de Flutter:

1. Abre el archivo: `apps/mobile_flutter/lib/firebase_options.dart`

2. Reemplaza los valores de plantilla con los valores reales de tu `google-services.json`:

```dart
static const FirebaseOptions android = FirebaseOptions(
  apiKey: 'AIzaSy...', // current_key del google-services.json
  appId: '1:553732175905:android:...', // mobilesdk_app_id del google-services.json
  messagingSenderId: '553732175905', // project_number del google-services.json
  projectId: 'control-fallas-inacap', // project_id del google-services.json
  storageBucket: 'control-fallas-inacap.appspot.com', // storage_bucket del google-services.json
);
```

**Mapeo de valores:**
- `apiKey` → `client[0].api_key[0].current_key`
- `appId` → `client[0].client_info.mobilesdk_app_id`
- `messagingSenderId` → `project_info.project_number`
- `projectId` → `project_info.project_id`
- `storageBucket` → `project_info.storage_bucket`

---

## Paso 3: Habilitar Cloud Messaging API

1. En Firebase Console, ve a **Project Settings** (Configuración del proyecto)
2. Ve a la pestaña **Cloud Messaging**
3. Si no está habilitada, haz clic en **Enable Cloud Messaging API**
4. Copia el **Server Key** (lo necesitarás más adelante, aunque no es estrictamente necesario con Firebase Admin SDK)

---

## Paso 4: Generar credenciales de Firebase Admin SDK (Backend)

Para que el backend (Next.js) pueda enviar notificaciones push, necesitas configurar Firebase Admin SDK:

### 4.1 Generar clave privada

1. En Firebase Console, ve a **Project Settings** → **Service Accounts**
2. Haz clic en **Generate New Private Key**
3. Confirma haciendo clic en **Generate Key**
4. Se descargará un archivo JSON (por ejemplo: `control-fallas-inacap-firebase-adminsdk-xxxxx.json`)

### 4.2 Configurar variables de entorno (Opción A - RECOMENDADA para producción)

Abre el archivo `apps/web/.env.local` y actualiza estas variables:

```bash
# Firebase Admin SDK (Backend - Para notificaciones push)
FIREBASE_PROJECT_ID=control-fallas-inacap
FIREBASE_CLIENT_EMAIL=firebase-adminsdk-xxxxx@control-fallas-inacap.iam.gserviceaccount.com
FIREBASE_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\nTU_PRIVATE_KEY_COMPLETA_AQUI\n-----END PRIVATE KEY-----\n"
```

**Valores a reemplazar:**
- `FIREBASE_PROJECT_ID`: El `project_id` del JSON descargado
- `FIREBASE_CLIENT_EMAIL`: El `client_email` del JSON descargado
- `FIREBASE_PRIVATE_KEY`: El `private_key` del JSON descargado (**incluye los saltos de línea `\n`**)

**IMPORTANTE sobre FIREBASE_PRIVATE_KEY:**
- Copia el valor completo de `private_key` del JSON
- Los saltos de línea deben estar como `\n` literalmente
- Envuélvelo entre comillas dobles
- Ejemplo:
  ```
  FIREBASE_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\nMIIEvQIBADANBgkqhkiG9w0...\n-----END PRIVATE KEY-----\n"
  ```

### 4.3 Configurar archivo JSON (Opción B - Solo para desarrollo local)

Si prefieres usar el archivo JSON directamente (solo desarrollo):

1. Renombra el archivo descargado a: `firebase-service-account.json`
2. Colócalo en: `apps/web/firebase-service-account.json`
3. **IMPORTANTE**: Asegúrate de que este archivo esté en `.gitignore` para no subirlo a GitHub

---

## Paso 5: Verificar la configuración

### 5.1 Backend (Next.js)

1. Abre una terminal en `apps/web`
2. Ejecuta:
   ```bash
   npm run dev
   ```
3. Busca en los logs:
   ```
   ✅ Firebase Admin inicializado con variables de entorno
   ```
   O si usas el archivo JSON:
   ```
   ✅ Firebase Admin inicializado con archivo JSON
   ```

### 5.2 Mobile (Flutter)

1. Conecta un dispositivo Android o inicia un emulador
2. Abre una terminal en `apps/mobile_flutter`
3. Ejecuta:
   ```bash
   flutter pub get
   flutter run
   ```
4. Busca en los logs:
   ```
   ✅ Firebase inicializado correctamente
   ✅ Suscrito al topic "soporte-tickets"
   ```

---

## Paso 6: Probar notificaciones

### 6.1 Crear un ticket desde Desktop

1. Abre la app de escritorio (`apps/desktop`)
2. Reporta una falla en algún equipo
3. Esto debería crear un ticket y enviar una notificación push

### 6.2 Verificar en Mobile

1. La app móvil debería recibir una notificación:
   - **Título**: "Nuevo Ticket Reportado"
   - **Cuerpo**: "Fallas en [Nombre del laboratorio] - X equipos"

### 6.3 Revisar logs

**Backend:**
```
📱 Notificación push enviada para ticket: 123
```

**Mobile:**
```
📬 Notificación recibida: Nuevo Ticket Reportado
```

---

## Paso 7: Pruebas de notificaciones (Opcional)

Puedes enviar una notificación de prueba desde Firebase Console:

1. Ve a **Cloud Messaging** en Firebase Console
2. Haz clic en **Send your first message**
3. Ingresa:
   - **Notification title**: "Prueba"
   - **Notification text**: "Esto es una prueba"
4. Selecciona como target: **Topic** → `soporte-tickets`
5. Haz clic en **Send message**

La app móvil debería recibir esta notificación.

---

## Troubleshooting

### Error: "Default FirebaseApp is not initialized"

**Solución**: Verifica que `google-services.json` esté en la ubicación correcta y que los valores en `firebase_options.dart` sean correctos.

### Error: "Failed to get token"

**Solución**:
- Verifica que los permisos de notificaciones estén habilitados en el dispositivo
- Revisa que Cloud Messaging API esté habilitada en Firebase Console
- Verifica que el package name en `google-services.json` coincida con el de tu app

### Error al enviar notificaciones desde el backend

**Solución**:
- Verifica que las variables de entorno (`FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY`) estén configuradas correctamente
- Si usas el archivo JSON, verifica que esté en la ubicación correcta
- Revisa los logs del backend para más detalles del error

### Las notificaciones no llegan cuando la app está en background

**Solución**:
- Verifica que el handler de background messages esté configurado correctamente en `main.dart`
- En Android, verifica que la app no esté siendo optimizada por el sistema (Battery optimization)

### Error: "PERMISSION_DENIED"

**Solución**:
- Regenera la clave privada de Firebase Admin SDK
- Verifica que el Service Account tenga los permisos correctos (debe ser Editor o Admin)

---

## Archivos importantes

- `apps/mobile_flutter/android/app/google-services.json` - Configuración de Firebase para Android
- `apps/mobile_flutter/lib/firebase_options.dart` - Configuración de Firebase para Flutter
- `apps/web/.env.local` - Variables de entorno del backend (incluye Firebase Admin SDK)
- `apps/mobile_flutter/lib/services/notification_service.dart` - Servicio de notificaciones
- `apps/web/src/lib/firebase-admin.ts` - Firebase Admin SDK para el backend

---

## Seguridad

**NUNCA subas a GitHub:**
- ❌ `google-services.json` (ya está en `.gitignore`)
- ❌ `firebase-service-account.json` (ya está en `.gitignore`)
- ❌ `.env.local` con las credenciales reales (ya está en `.gitignore`)
- ❌ Las claves privadas de Firebase Admin SDK

**Para producción:**
- Usa variables de entorno en tu plataforma de hosting (Vercel, Heroku, etc.)
- Nunca hardcodees las credenciales en el código
- Rota las claves regularmente

---

## Resumen de pasos rápidos

1. ✅ Descargar `google-services.json` y colocarlo en `apps/mobile_flutter/android/app/`
2. ✅ Actualizar `firebase_options.dart` con los valores correctos
3. ✅ Generar clave privada de Firebase Admin SDK
4. ✅ Actualizar variables de entorno en `apps/web/.env.local`
5. ✅ Ejecutar `flutter pub get` en `apps/mobile_flutter`
6. ✅ Probar creando un ticket desde la app de escritorio

---

Si tienes problemas con la configuración, revisa los logs tanto del backend como de la app móvil para identificar el error específico.
