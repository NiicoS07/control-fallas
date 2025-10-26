# 🔥 Configuración de Firebase para Sincronización en Tiempo Real

Este documento explica cómo configurar Firebase para habilitar la sincronización en tiempo real en producción (Vercel).

## 📋 Resumen

- **Desarrollo local:** Usa `BroadcastChannel` (sin configuración necesaria)
- **Producción (Vercel):** Usa `Firebase Firestore` para sincronización real entre usuarios

---

## 🚀 Paso 1: Crear proyecto en Firebase

1. Ve a [Firebase Console](https://console.firebase.google.com/)
2. Haz clic en **"Add project"** (Crear proyecto)
3. Nombre del proyecto: `control-fallas` (o el que prefieras)
4. Habilita Google Analytics si lo deseas (opcional)
5. Haz clic en **"Create project"**

---

## 🔑 Paso 2: Obtener credenciales del cliente (Frontend)

### 2.1 Registrar una aplicación web

1. En Firebase Console, ve a **Project Settings** (⚙️ > Project settings)
2. En la sección **"Your apps"**, haz clic en el ícono **`</>`** (Web)
3. Nombre de la app: `control-fallas-web`
4. **NO** marques "Firebase Hosting" (ya usamos Vercel)
5. Haz clic en **"Register app"**

### 2.2 Copiar las credenciales

Verás un objeto como este:

```javascript
const firebaseConfig = {
  apiKey: "AIzaSyXXXXXXXXXXXXXXXXXXXXXXXXX",
  authDomain: "control-fallas.firebaseapp.com",
  projectId: "control-fallas",
  storageBucket: "control-fallas.appspot.com",
  messagingSenderId: "123456789012",
  appId: "1:123456789012:web:abcdef123456"
};
```

### 2.3 Agregar a Vercel (variables de entorno públicas)

En Vercel Dashboard > tu proyecto > Settings > Environment Variables:

```
NEXT_PUBLIC_FIREBASE_API_KEY=AIzaSyXXXXXXXXXXXXXXXXXXXXXXXXX
NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=control-fallas.firebaseapp.com
NEXT_PUBLIC_FIREBASE_PROJECT_ID=control-fallas
NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET=control-fallas.appspot.com
NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID=123456789012
NEXT_PUBLIC_FIREBASE_APP_ID=1:123456789012:web:abcdef123456
```

---

## 🔐 Paso 3: Obtener credenciales del servidor (Backend)

### 3.1 Crear Service Account

1. En Firebase Console, ve a **Project Settings** > **Service Accounts**
2. Haz clic en **"Generate new private key"**
3. Confirma haciendo clic en **"Generate key"**
4. Se descargará un archivo JSON como: `control-fallas-firebase-adminsdk-xxxxx.json`

### 3.2 Preparar el JSON para Vercel

**IMPORTANTE:** Vercel necesita el JSON en **una sola línea**, sin saltos de línea.

#### Opción A: Manual (recomendado)

1. Abre el archivo JSON descargado
2. Copia **TODO** el contenido
3. Ve a [jsonformatter.org/json-minify](https://jsonformatter.org/json-minify)
4. Pega el JSON y haz clic en "Minify"
5. Copia el resultado (será una sola línea)

#### Opción B: Con comando (Linux/Mac)

```bash
cat control-fallas-firebase-adminsdk-xxxxx.json | tr -d '\n'
```

### 3.3 Agregar a Vercel

En Vercel Dashboard > tu proyecto > Settings > Environment Variables:

**Variable:**
```
FIREBASE_SERVICE_ACCOUNT_KEY
```

**Valor:** (pega el JSON minificado en una sola línea)
```
{"type":"service_account","project_id":"control-fallas","private_key_id":"abc123...","private_key":"-----BEGIN PRIVATE KEY-----\nMIIE...\n-----END PRIVATE KEY-----\n","client_email":"firebase-adminsdk-xxxxx@control-fallas.iam.gserviceaccount.com",...}
```

**Importante:**
- Asegúrate de que los `\n` dentro de `private_key` estén presentes (son necesarios)
- NO añadas comillas extras, solo el JSON minificado

---

## 🔄 Paso 4: Habilitar Firestore

1. En Firebase Console, ve a **Firestore Database**
2. Haz clic en **"Create database"**
3. Selecciona **"Start in production mode"** (configuraremos las reglas después)
4. Elige la ubicación: `us-central1` (o la más cercana a tus usuarios)
5. Haz clic en **"Enable"**

---

## 🔒 Paso 5: Configurar reglas de seguridad

### 5.1 Ir a Firestore Rules

1. En Firebase Console, ve a **Firestore Database** > **Rules**

### 5.2 Pegar estas reglas

```javascript
rules_version = '2';

service cloud.firestore {
  match /databases/{database}/documents {
    // Colección de eventos (para sincronización en tiempo real)
    match /events/{eventId} {
      // Solo el servidor puede escribir
      allow write: if false;

      // Los clientes pueden leer todos los eventos
      allow read: if true;
    }

    // Colección de equipos (si decides usarla)
    match /equipos/{equipoId} {
      // Solo el servidor puede escribir
      allow write: if false;

      // Los clientes pueden leer
      allow read: if true;
    }

    // Por defecto: denegar todo
    match /{document=**} {
      allow read, write: if false;
    }
  }
}
```

### 5.3 Publicar las reglas

Haz clic en **"Publish"**

---

## ⚙️ Paso 6: Activar Firebase en Vercel

### 6.1 Agregar variable de activación

En Vercel Dashboard > Environment Variables:

```
NEXT_PUBLIC_REALTIME_PROVIDER=firebase
```

**Importante:** Esta variable debe estar en **Production**, **Preview** y **Development**.

### 6.2 Redesplegar

1. Ve a Deployments en Vercel
2. Haz clic en los 3 puntos del último deploy
3. Selecciona **"Redeploy"**
4. Marca **"Use existing Build Cache"** = OFF (para forzar rebuild)
5. Haz clic en **"Redeploy"**

---

## ✅ Paso 7: Verificar que funciona

### 7.1 Ver logs del servidor

En Vercel > tu deployment > Function Logs, deberías ver:

```
✅ Firebase Admin SDK inicializado con Service Account
📧 Service Account Email: firebase-adminsdk-xxxxx@control-fallas.iam.gserviceaccount.com
🆔 Project ID: control-fallas
```

### 7.2 Ver logs del cliente

Abre la consola del navegador en tu app desplegada:

```
✅ Conectado a Firebase
🔥 [Firebase] Suscribiéndose al canal: labs
🔥 [Firebase] Suscribiéndose al canal: equipos-updated
```

### 7.3 Probar sincronización

1. Abre la app en **Chrome** en tu PC
2. Abre la app en **Safari** en tu celular
3. En Chrome, crea un laboratorio nuevo
4. En Safari, deberías ver el laboratorio aparecer **automáticamente** sin recargar

**Logs esperados en Safari:**
```
🔥 [Firebase] Evento recibido en canal labs: {type: 'lab-created', laboratorioId: 5}
♻️ Recargando laboratorios...
```

---

## 🐛 Troubleshooting

### Error: "Firebase config incompleta"

**Causa:** Faltan variables de entorno del cliente.

**Solución:**
1. Verifica que todas las variables `NEXT_PUBLIC_FIREBASE_*` estén en Vercel
2. Redespliega sin caché

---

### Error: "Firebase admin DB no está inicializado"

**Causa:** La variable `FIREBASE_SERVICE_ACCOUNT_KEY` está mal formateada.

**Solución:**
1. Verifica que el JSON esté en **una sola línea**
2. Verifica que los `\n` dentro de `private_key` estén presentes
3. NO agregues comillas extras al valor

---

### Error: "Missing or insufficient permissions"

**Causa:** Las reglas de Firestore son muy restrictivas.

**Solución:**
1. Ve a Firestore > Rules
2. Verifica que la regla de `events` permita `allow read: if true;`
3. Publica las reglas

---

### Los eventos no llegan en tiempo real

**Causa:** El servidor no está escribiendo a Firestore.

**Solución:**
1. Ve a Firebase Console > Firestore Database
2. Busca la colección `events`
3. Si está vacía o no existe, verifica los logs del servidor en Vercel
4. Debería haber mensajes como: `✅ Firebase: Evento publicado con ID abc123`

---

## 🔄 Volver a BroadcastChannel (modo desarrollo)

Si quieres desactivar Firebase temporalmente:

1. En Vercel, cambia la variable:
   ```
   NEXT_PUBLIC_REALTIME_PROVIDER=broadcast
   ```
2. Redespliega

---

## 📊 Monitoreo de uso

Firebase tiene un plan gratuito generoso:

- **Lecturas:** 50,000 por día
- **Escrituras:** 20,000 por día
- **Borrados:** 20,000 por día

Para ver tu uso:
1. Firebase Console > Usage and billing
2. Firestore Database

---

## 🎯 Resumen de variables en Vercel

```bash
# Cliente (públicas)
NEXT_PUBLIC_REALTIME_PROVIDER=firebase
NEXT_PUBLIC_FIREBASE_API_KEY=AIzaSy...
NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=control-fallas.firebaseapp.com
NEXT_PUBLIC_FIREBASE_PROJECT_ID=control-fallas
NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET=control-fallas.appspot.com
NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID=123456789012
NEXT_PUBLIC_FIREBASE_APP_ID=1:123456789012:web:abc123

# Servidor (privada)
FIREBASE_SERVICE_ACCOUNT_KEY={"type":"service_account",...}
```

---

¡Listo! Ahora tu app tiene sincronización en tiempo real entre todos los usuarios conectados. 🎉
