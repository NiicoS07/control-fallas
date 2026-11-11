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

## Recuperación y diagnóstico de clientes

En móvil, una señal de revocación cuya confirmación falla por red o 5xx queda
pendiente. Tiene un reintento propio (2 s iniciales, backoff hasta 60 s),
independiente del modo socket/rest_only y del polling de datos. Un refresh de
configuración también reintenta la pendiente. Una API 200 la descarta; un
401/403 seguido de renew rechazado cierra la sesión. Cerrar o reemplazar la
sesión, cambiar el token o cambiar de servidor cancela esa confirmación.

Las mutaciones de token e información del usuario comparten una generación y
una cola en el proceso móvil. Login y renew solo confirman el guardado cuando
ambas escrituras terminan en la misma generación/origen. Un logout invalida la
sesión local inmediatamente: elimina los datos actuales y deja una limpieza
ordenada después de las escrituras anteriores. Así una escritura nativa tardía
no restaura el token ni borra un login posterior. Esto cubre el almacenamiento
seguro de iOS, que puede intercalar operaciones nativas.

Los warnings de handshake se muestrean por motivo/principal truncado: una
muestra por 30 s y un contador agregado de rechazos adicionales. El mapa tiene
un límite de 256 claves más una agrupación de exceso, sin expulsiones que
permitan eludir el límite. Los agregados también se publican sin nuevas
conexiones y al cerrar el proceso; nunca incluyen tokens ni secretos.

## Ciclos del worker y prioridad de revocaciones

El worker mantiene el intervalo de 1 s y ejecuta como máximo un tick a la vez.
Si el anterior sigue activo, descarta ese disparo; no forma una cola. El
contador `ticksSkipped` en `/metrics` cuenta todas las omisiones y el warning
se muestrea cada 30 s. El guardia se libera en `finally`, también ante fallos.
Se conserva `setInterval` con guardia en vez de encadenar `setTimeout`: el
encadenado añadiría otro segundo completo después de cada tick y aumentaría
la latencia normal de revocación. SIGTERM y SIGINT detienen el intervalo y el
logger, esperan el tick activo y cierran Socket.IO/HTTP antes de desconectar
Prisma. El HTTP sigue disponible durante esa espera para los POST internos
del tick; `close()` es idempotente.

Tras comprobar BD/configuración, el orden es revocaciones de sesión/principal,
revocaciones de tenant, drenado de sockets, FCM y mantenimiento/métricas. El
drenado tiene un presupuesto de **600 ms** y un máximo de **200 unidades**
(8 pasadas de hasta 25 pares despacho/emisión). Reclama una fila por operación,
comprueba el presupuesto entre operaciones y limita el timeout HTTP al tiempo
restante. Así no deja una tanda reclamada sin atender al agotar el presupuesto.
Las consultas conservan el FIFO por `(destinationKey, orderingKey)` y la
exclusión de una entrega anterior con lease PROCESSING vigente. Una ráfaga
normal sigue avanzando dentro del mismo tick; el remanente queda para otro.

Los claims de sesión, principal y tenant usan `updateMany` con controlId y
estado PENDING o PROCESSING con lease vencido. Solo `count === 1` autoriza el
fan-out; incrementar attempts y asignar el lease son parte de ese mismo CAS.
La transición a PROCESSED también exige status PROCESSING y el mismo leaseOwner.
Los claims de EventDelivery y SocketAcceptance ya eran atómicos mediante
`FOR UPDATE SKIP LOCKED`; no se necesitan migraciones.

La regresión se cubre en `apps/realtime-worker/test/tick.integration.test.js`:
intervalos perdidos durante un tick lento, recuperación tras error, cierre
ordenado (también con proceso real y consulta Postgres lenta), carreras sobre
los tres journals con clientes Socket.IO reales, claim/despacho concurrente
de entregas y prioridad/presupuesto ante 500 entregas pendientes. Las pruebas
cargan el entry point sin modificar su fuente; inyectan el reloj de disparos,
señales y dependencias lentas, manteniendo HTTP/Socket.IO y los CAS contra BD.

## Límites conocidos

- **Mantener una sola instancia del worker para el fan-out.** El CAS impide
  que dos lectores reclamen simultáneamente una revocación PENDING o con el
  mismo lease vencido. El journal sigue siendo global y los sockets locales:
  el proceso ganador solo desconecta sus propios sockets y puede marcar la
  fila PROCESSED antes de que otro proceso aplique la revocación a los suyos.
  Un claim atómico no distribuye el evento a todas las instancias. Para
  escalar se necesita difusión/coordinación entre procesos (por ejemplo un
  canal compartido de control con aplicación local en cada worker), no una
  migración para resolver esta carrera.
- **Presupuesto cooperativo, sin garantía dura de tick menor a 1 s.** Una
  consulta BD o poda de suscriptores ya iniciada puede exceder los 600 ms.
  Tampoco se acotan aquí los envíos FCM ni el fan-out de revocaciones (cada
  socket puede esperar su ack hasta 2 s). Esas operaciones pueden prolongar
  el tick y retrasar una revocación creada durante él; se observan como ticks
  omitidos. La prioridad elimina la espera detrás de una ráfaga de sockets
  que ya estaba pendiente, sin prometer un SLA absoluto con dependencias lentas.
- **Los leases conservan semántica de reintento, no exactly-once.** Duran 15 s;
  un fallo después de emitir pero antes de persistir, o un fan-out que exceda
  el lease con otro proceso reclamándolo, puede repetir efectos. El CAS evita
  el doble claim inicial y la finalización por un dueño desplazado, pero no
  renueva leases ni hace transaccional el envío al socket. El despliegue de
  una instancia sigue siendo el soportado.
- **Cierre con dependencias bloqueadas.** El apagado espera el tick; no fuerza
  la salida a los 1 s mientras escribe en BD. Si una dependencia nunca termina,
  el cierre también puede esperar indefinidamente y requiere el timeout de
  terminación del supervisor del proceso.
- **Cliente web.** `apps/web/src/lib/realtime/providers/socket.ts` conserva las sesiones
  ante `DEPENDENCY_UNAVAILABLE` y `SERVER_MISCONFIGURED`, pero actualmente
  no reintenta la conexión ni activa fallback por esos códigos. No se cambia
  ese provider aquí.
- **Respuesta de renew perdida.** Si el servidor confirma la rotación y se
  pierde la respuesta antes de guardar S2, S1 ya quedó revocada. Repetir el
  mismo `Idempotency-Key` no recupera hoy el resultado: `authenticateRequest`
  rechaza S1 antes de `withIdempotency`. La mitigación segura requiere un
  diseño separado: clave persistida antes de enviar, coincidencia exacta de
  S1 + clave + operación, recuperación del **mismo** resultado, ventana breve,
  solo motivo RENEW y nueva validación de principal, épocas y tenant. No se
  permite reutilizar S1 ni se implementa ese replay en este cambio. Nota
  relacionada: una petición cancelada puede alcanzar a escribirse entera en el
  socket antes de que el cierre lo destruya, así que el servidor puede
  procesarla aunque el cliente ya no vaya a leer la respuesta.


## Transporte cancelable y finalización de autenticación

Cada validación/renovación posee un cliente HTTP dedicado. El timeout cierra
el cliente, y el intento no libera su scope ni permite otro retry hasta que
termina el transporte anterior o vence el plazo de seguridad descrito abajo. El cierre de sesión y los cambios de token u
origen abortan los transportes activos. Esto también se aplica al arranque en
frío y a la renovación compartida. Las pruebas observan los sockets TCP del
peer de un HttpServer real: un handler HTTP retenido puede seguir contando en
`connectionsInfo()` aunque el peer TCP ya haya enviado FIN.

`HttpClient.close(force: true)` solo cancela las conexiones que ya existen y
`Socket.startConnect` resuelve de forma asíncrona, así que una cancelación
puede caer antes de que el socket nazca. Por eso cada petición es dueña de su
`HttpClient` y el cierre se repite mientras el transporte no haya terminado:
primero con retardos crecientes (10 ms … 1,6 s) y después cada 1,6 s, sin
rendirse. No se rinde porque establecer la conexión puede tardar varios
segundos en una red móvil degradada (DNS + TCP + TLS): si el reintento parara
antes, ese socket y su cliente quedarían vivos indefinidamente y la petición
abandonada se escribiría al servidor después de cerrar la sesión local. La
contrapartida es un temporizador por petición cada 1,6 s mientras el
transporte no asiente; en la práctica asienta en cuanto el cierre alcanza a la
conexión. La liberación del scope, en cambio, sí tiene un plazo de seguridad
de un segundo: pasado ese plazo el intento se da por liberado y se registra en
debug, para que `endSession()` y el logout nunca queden esperando a una
petición colgada.

Un cierre confirmado se identifica con su propio token de ciclo de vida, no
con la generación de sesión: el `endSession()` del cierre cancela las
operaciones en vuelo (checkAuth, login, renovación) y el `catch` de cualquiera
de ellas podía provocar otro `endSession()` que descartaba la decisión ya
confirmada por la API, dejando la sesión «sin conexión» con un token muerto en
vez del motivo real. Solo una sesión realmente nueva (`startSession`, es decir
un login) o un cierre posterior reemplazan esa decisión, y las operaciones
canceladas esperan al cierre en lugar de publicar un fallo transitorio encima.

Un cierre confirmado conserva la identidad de autenticación (generación,
origen y token) hasta el borrado condicionado y la publicación del aviso.
Después de cada espera se comprueba esa identidad o el recibo de borrado:
una sesión nueva no se borra ni recibe el motivo de una sesión anterior.
Los avisos también se serializan y descartan escrituras obsoletas.

Si falla una parte del guardado token + user_info, se invalida y limpia el
par completo dentro de la cola antes de permitir nuevas escrituras. Nunca se
mezcla el token de una cuenta con los metadatos de otra.

### Límites operativos adicionales

- Los limpiadores de caché sensible reciben la comprobación de ciclo de vida
  del cierre (`isCurrent`) y deben consultarla después de cada espera: un
  limpiador que ya estaba ejecutándose terminaba después de que entrara otra
  cuenta y borraba la caché nueva. Los dos limpiadores de la app (mapa y
  tickets) la consultan antes de borrar; uno nuevo que la ignore volvería a
  poder vaciar la caché de una sesión posterior, porque el borrado ocurre
  dentro del propio limpiador y el servicio no puede impedirlo desde fuera.
  Las pruebas registran limpiadores sintéticos: que los dos reales honren el
  predicado está en su código, no cubierto por una prueba.
- Al terminar una cuenta se borran el diario de eventos, sus watermarks y la
  caché de planos. Si en ese momento ya entró otra cuenta, la limpieza se
  detiene para no tocar lo suyo, y los restos de la cuenta anterior pueden
  quedar en el diario: no están etiquetados por cuenta, así que no se pueden
  distinguir de los nuevos.
- **Autenticación en web.** `session_request_scope.dart` es el único
  `dart:io` de `lib/`: `flutter build web` compila (en web `dart:io` existe
  como stub), pero `HttpClient()` lanza `UnsupportedError` en ejecución, así
  que en web fallaría todo login/validate/renew. La app se publica para
  android/ios (`flutter build apk`) y no hay CI web, de modo que hoy el
  impacto es nulo; soportar web exigiría un import condicional con fallback
  a `http.Client()`.
- Un `checkAuth()` o un `login()` que arranque mientras un cierre confirmado
  está entre el borrado del token y el registro del aviso incrementa
  `_authOperation`, con lo que el aviso no llega a guardarse: la sesión se
  cierra igual y el token se borra, pero el usuario llega al login sin ver el
  motivo.
- Un cambio de servidor durante un cierre confirmado descarta ese cierre (el
  setter de `publicOrigin` cambia la generación de autenticación y la
  identidad deja de coincidir): el token viejo queda en el almacenamiento y
  la app sigue mostrando la cuenta anterior hasta el siguiente `checkAuth`,
  que recibe 401 contra el servidor nuevo y vuelve a cerrar. El servidor
  rechaza esa sesión mientras tanto.
- La espera de `_closureAlreadyPublished` no tiene plazo: un paso del cierre
  que no termine detiene también la vía de fallo transitorio de `checkAuth()`
  y `login()`. Es otra obligación del contrato cooperativo: los limpiadores
  registrados no pueden bloquear.
- Una operación nativa de almacenamiento que **nunca termina** mantiene
  bloqueada la cola y un login posterior puede seguir esperando. No se añade
  un deadline que salte la cola: el API del plugin no permite cancelar esa
  escritura, y hacerlo reabriría las carreras de persistencia. El cierre
  local invalida las lecturas y conserva su limpieza posterior ordenada;
  se requiere recuperar/reiniciar el almacenamiento del dispositivo si la
  operación nativa no responde. Un error que sí termina no envenena la cola.
- Al superar las 256 claves de diagnóstico de handshake, los nuevos motivos
  se agrupan en el bucket de exceso: se conserva el conteo total exacto y la
  decisión de autorización, pero se pierde el desglose por motivo de ese
  exceso (incluidos PRINCIPAL_INACTIVE y TENANT_SUSPENDED). Se prioriza
  acotar memoria y volumen de logs durante una inundación; no se cambia
  el logger en esta corrección.
