# Tiempo real local

Nginx escucha en 3000 y deriva Next a 3001 y Socket.IO al worker en 3002.
El worker necesita el **mismo NEXTAUTH_SECRET y DATABASE_URL** de Next y
CF_INTERNAL_EVENT_KEYS para despachar eventos. No copie secretos al repositorio.
Desde apps/realtime-worker, en una shell POSIX:

```sh
set -a
. ../web/.env.local
set +a
WS_PORT=3002 npm run dev
```

El `.env.local` debe contener asignaciones válidas de shell; si no es así,
inicie el proceso con esas variables exportadas por su gestor de entorno.
El worker también lee su propio `.env`, pero no busca automáticamente el de Next.

Sin NEXTAUTH_SECRET el worker se niega a arrancar (excepto NODE_ENV=test).
Sin CF_INTERNAL_EVENT_KEYS muestra una advertencia: el socket puede conectar,
pero el despacho de eventos queda deshabilitado. Compruebe `/readyz` y los logs.
Los rechazos de handshake registran código y motivo sin tokens ni secretos;
los identificadores aparecen truncados. SERVER_MISCONFIGURED y
DEPENDENCY_UNAVAILABLE son fallos del servidor, no credenciales inválidas.

Renovar rota S1 por S2 y revoca S1. El worker desconecta S1 sin emitir
session.revoked para RENEW. LOGOUT, cambio de contraseña, desactivación y
suspensión mantienen la revocación y desconexión normales. Los clientes
confirman con la API antes de borrar una sesión ante señales del socket.
