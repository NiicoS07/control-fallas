# Sistema de Actualización en Tiempo Real

Este proyecto incluye un sistema de actualización en tiempo real que permite sincronizar cambios en equipos automáticamente entre dispositivos y pestañas sin necesidad de recargar la página (F5).

## Modos de Operación

### 1. Modo BroadcastChannel (Por defecto)
- **Sincronización**: Solo entre pestañas del mismo navegador
- **Configuración mínima**: No requiere servicios externos
- **Ideal para**: Desarrollo y producción básica

### 2. Modo Firebase/Firestore
- **Sincronización**: Entre todos los dispositivos y pestañas
- **Configuración**: Requiere proyecto de Firebase
- **Ideal para**: Producción con múltiples usuarios

## Configuración

### Modo BroadcastChannel (Sin configuración adicional)

1. El sistema ya está configurado por defecto
2. Funciona inmediatamente sin cambios adicionales
3. La sincronización funciona entre pestañas del mismo navegador

### Modo Firebase (Opcional)

#### Paso 1: Crear Proyecto en Firebase

1. Ve a [Firebase Console](https://console.firebase.google.com/)
2. Crea un nuevo proyecto o selecciona uno existente
3. Activa Firestore Database:
   - Ve a "Build" > "Firestore Database"
   - Click en "Create database"
   - Selecciona "Start in production mode" (o test mode para desarrollo)
   - Elige la ubicación más cercana

#### Paso 2: Obtener Credenciales

1. En la consola de Firebase, ve a "Project Settings" (⚙️)
2. En la pestaña "General", busca "Your apps"
3. Click en el icono "</>" para crear una Web App
4. Copia las credenciales que aparecen

#### Paso 3: Configurar Variables de Entorno

Crea o edita el archivo `.env.local` en la raíz del proyecto:

```bash
# Cambiar el proveedor a Firebase
NEXT_PUBLIC_REALTIME_PROVIDER=firebase

# Pegar las credenciales de Firebase
NEXT_PUBLIC_FIREBASE_API_KEY=tu-api-key
NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=tu-proyecto.firebaseapp.com
NEXT_PUBLIC_FIREBASE_PROJECT_ID=tu-proyecto-id
NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET=tu-proyecto.appspot.com
NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID=tu-sender-id
NEXT_PUBLIC_FIREBASE_APP_ID=tu-app-id
```

#### Paso 4: Configurar Reglas de Seguridad en Firestore

En la consola de Firebase, ve a "Firestore Database" > "Rules" y configura:

```javascript
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    // Colección de equipos - lectura pública, escritura desde servidor
    match /equipos/{equipoId} {
      allow read: if true;
      allow write: if false; // Solo desde el servidor/admin
    }

    // Si decides usar lab_summaries (opcional)
    match /lab_summaries/{labId} {
      allow read: if true;
      allow write: if false;
    }
  }
}
```

**Nota**: Las reglas permiten lectura pública pero escritura solo desde el servidor. Los clientes solo leen en tiempo real, no escriben directamente.

#### Paso 5: Sincronizar Datos (Opcional)

Para que Firebase refleje los datos de tu base de datos PostgreSQL, tienes dos opciones:

**Opción A**: Trigger en PostgreSQL que sincroniza a Firestore (recomendado para producción)
- Requiere configurar triggers en tu BD
- Mantiene automáticamente Firestore actualizado

**Opción B**: Sincronización desde la aplicación
- Cuando cambies un equipo en la API, también actualiza Firestore
- Más simple pero requiere modificar cada endpoint que modifica equipos

Por ahora, el sistema funciona en modo BroadcastChannel sin necesidad de sincronización.

## Uso en Desarrollo

### Con Emulador de Firebase (Recomendado para desarrollo)

1. Instala Firebase CLI:
```bash
npm install -g firebase-tools
```

2. Inicia sesión:
```bash
firebase login
```

3. Inicia el emulador:
```bash
firebase emulators:start --only firestore
```

4. Configura el emulador en `.env.local`:
```bash
NEXT_PUBLIC_FIREBASE_USE_EMULATOR=true
```

## Cómo Funciona

### Arquitectura

```
┌─────────────────┐
│   Usuario A     │
│  (Navegador 1)  │
└────────┬────────┘
         │
         ▼
┌─────────────────────────────────┐
│    Sistema de Tiempo Real       │
│                                  │
│  ┌──────────┐   ┌────────────┐ │
│  │Firebase  │ o │Broadcast   │ │
│  │Provider  │   │Channel     │ │
│  └──────────┘   └────────────┘ │
│                                  │
│  Hooks: useLabStatus()          │
│         useEquiposByLab()       │
│         usePisoLabsStatuses()   │
└─────────────────────────────────┘
         │
         ▼
┌─────────────────┐
│   Usuario B     │
│  (Navegador 2)  │
└─────────────────┘
```

### Flujo de Actualización

1. **Usuario A** cambia el estado de un equipo a "FALLA_REPORTADA"
2. El cambio se guarda en PostgreSQL (via API)
3. **Si modo Firebase**:
   - El cambio se sincroniza a Firestore
   - Firestore notifica a todos los clientes suscritos
   - Los componentes de Usuario B se actualizan automáticamente
4. **Si modo BroadcastChannel**:
   - El componente que hizo el cambio publica un evento
   - Otras pestañas del mismo navegador reciben el evento
   - Los componentes se actualizan automáticamente

### Componentes Integrados

Los siguientes componentes ya tienen tiempo real integrado:

- ✅ **MapaPisos**: Colores de labs/aulas se actualizan automáticamente
- ✅ **Vista de Laboratorios** (`/laboratorios/vista`): Estados en tiempo real
- ✅ **Vista de Aulas** (`/aulas/vista`): Estados en tiempo real
- ✅ **Detalles de Lab** (`/laboratorios/[id]`): Lista de equipos en vivo
- ✅ **Detalles de Aula** (`/aulas/[id]`): Lista de equipos en vivo

## Troubleshooting

### "Firebase config incompleta"
- Verifica que todas las variables `NEXT_PUBLIC_FIREBASE_*` estén configuradas
- Reinicia el servidor de desarrollo después de cambiar `.env.local`

### Los cambios no se reflejan
- **Modo BroadcastChannel**: Solo funciona entre pestañas del mismo navegador
- **Modo Firebase**: Verifica que Firestore esté sincronizado con PostgreSQL

### Errores de permisos en Firestore
- Revisa las reglas de seguridad en Firebase Console
- Asegúrate de permitir lectura pública en la colección `equipos`

## Performance

### Optimizaciones Implementadas

- **Throttling**: Los updates se agrupan cada 16ms (60fps) para evitar renders excesivos
- **Suscripciones selectivas**: Solo se escuchan los labs/aulas del piso visible
- **Cleanup automático**: Los listeners se desuscriben al desmontar componentes
- **Fallback robusto**: Si Firebase falla, automáticamente usa BroadcastChannel

### Recomendaciones

- Para pisos con muchos labs (>20), considera pagination
- Monitorea el uso de Firestore en Firebase Console
- En producción, implementa rate limiting si es necesario

## Próximos Pasos (Opcional)

1. **Sincronización Automática a Firestore**
   - Implementar triggers en PostgreSQL
   - O modificar APIs para sincronizar cambios

2. **Notificaciones Push**
   - Usar Firebase Cloud Messaging
   - Alertar cuando hay fallas críticas

3. **Historial en Tiempo Real**
   - Mostrar cambios recientes en UI
   - Feed de actividad en vivo

## Soporte

Para más información sobre Firebase, consulta:
- [Documentación de Firestore](https://firebase.google.com/docs/firestore)
- [Guía de Next.js con Firebase](https://firebase.google.com/docs/web/setup)
