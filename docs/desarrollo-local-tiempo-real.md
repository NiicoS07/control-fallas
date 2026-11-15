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

## Varias ventanas y orígenes web

El diario durable del navegador usa `localStorage`, compartido entre ventanas
con el mismo origen. La deduplicación de invalidaciones pertenece a cada
instancia del cliente: que otra ventana haya marcado un evento como aplicado
no significa que esta haya actualizado sus vistas. Cada ventana procesa el
frame una vez y vuelve a pedir sus datos sin esperar foco o visibilidad.

`/realtime/config` y Socket.IO comparten una política CORS de orígenes
explícitos. El worker admite `NEXTAUTH_URL` y los orígenes adicionales de
`CF_REALTIME_ALLOWED_ORIGINS`, separados por comas. Por ejemplo, con Next detrás
de nginx en 3000 y otro Next en 3011:

```sh
CF_REALTIME_ALLOWED_ORIGINS=http://192.168.1.5:3011 WS_PORT=3002 npm run dev
```

Esto se exporta en el proceso del **worker**, junto con el entorno descrito
arriba. Reinícielo después de actualizar el código o esta variable. El
`NEXTAUTH_URL` del worker puede seguir en `http://192.168.1.5:3000`;
`NEXT_PUBLIC_WS_URL` de ambos Next apunta a `http://192.168.1.5:3000`. Los
`NEXT_PUBLIC_*` se incorporan al bundle: reinicie el dev server o reconstruya
Next si los cambia. Un origen incluye esquema, host y puerto: si abre
`localhost` en vez de la IP, añada también esos orígenes exactos.

Un 200 en `/socket.io` solo verifica el transporte. El navegador primero debe
poder leer `/realtime/config`; antes este endpoint no emitía CORS y bloqueaba
la conexión desde 3011. Compruebe su GET con `Origin` y que la respuesta
incluya `Access-Control-Allow-Origin` con ese mismo origen. La lista no usa
comodines ni modifica la autenticación del token o la autorización de scopes.
Los eventos de reparación y cambio técnico ya materializan EquipmentChanged,
TicketChanged o TicketItemChanged en la misma transacción que los datos.

## Prueba de entrega aislada

`apps/web/tests/realtime-web-delivery-integration.test.ts` requiere Postgres
efímero ya migrado, `DATABASE_URL` en `127.0.0.1` con puerto distinto de 5433,
`CF_TEST_EPHEMERAL_POSTGRES=1`, `NODE_ENV=test` y `TZ=UTC`. Se ejecuta desde
`apps/web` con `npx tsx --test tests/realtime-web-delivery-integration.test.ts`.

La prueba genera sus claves de sesión y despacho; inicia y detiene su propio
worker en un puerto libre, con entorno explícito y directorio temporal vacío
para impedir la carga de un `.env` local. No necesita Next, nginx ni el worker
de desarrollo, y descarta sus URLs, modos y credenciales heredadas. Antes
dependía accidentalmente de `CF_INTERNAL_EVENT_KEYS` en la shell: sin ella el
socket conectaba, pero el outbox no se despachaba y terminaba por timeout en
`EN_REPARACION`. El timeout sigue siendo de 12 s; si falla, informa solo
contadores de entrega y estado del proceso, sin secretos ni cuerpos.

## Escritorio, minimapas y refrescos silenciosos

Electron conecta desde **Node en el proceso principal**, no desde el renderer
`file://`. Su WebSocket y su GET `/realtime/config` no llevan el Origin del
renderer ni están sometidos al CORS del navegador. No añada `null`, `file://`,
`app://` o `*` a la allowlist: el token y la autorización del scope siguen siendo
obligatorios. El servidor configurado en desktop debe exponer `/socket.io/` y
`/realtime/config` (en local, nginx :3000; un Next aislado :3011 no lo hace).
No necesita nuevas variables de entorno respecto de la configuración anterior.

El escritorio une el scope de su propio laboratorio al conectar y lo vuelve a
unir después de reconectar. Así recibe también los cambios de equipos de alumnos
sin credencial propia; las salas automáticas siguen entregando sus tickets.
La reconexión de transporte usa 0,5–5 s; los rechazos transitorios de handshake
se reintentan tras 1 s con el token vigente. CONNECTED, tras aceptar el scope,
resincroniza silenciosamente. El inbox durable se recupera cuando React se
suscribe y solo se confirma después de aplicar sus lecturas, evitando perder
un ticket creado antes de que Inicio termine de montar.

Inventario de recargas:

- Desktop `MainScreen`: carga inicial al montar por usuario; eventos canónicos
  refrescan solo lab o tickets según queryKeys. Ráfagas se agrupan y un evento
  durante una lectura provoca una última lectura fresca. Se conserva el mapa,
  selección, página y scroll; las lecturas silenciosas no activan spinner ni
  esqueleto. Se eliminó el listener de foco.
- Desktop, fallback del renderer: cada 30 s **solo comprueba** antigüedad si el
  socket no está conectado; lee datos visibles de al menos 2 min y no reintenta
  una lectura fallida antes de 30 s. No lee datos de una ventana oculta ni hay
  listeners de blur/visibilitychange o efectos de ruta que recarguen el lab.
- Desktop `TicketDetailModal`: eliminó polling de 15 s; recibe snapshots del
  padre y filtra eventos del ticket abierto. El laboratorio ya cargado se
  comparte con el modal, sin pedirlo otra vez al abrirlo.
- Desktop `main`: conserva el ciclo de 60 s para sesión, branding y configuración;
  no carga laboratorios ni listas de tickets. `App` monta MainScreen por usuario;
  abrir/cerrar modales no lo vuelve a montar.
- Web `MapaPisos` y `admin/laboratorios`: se quitaron sus recargas por
  visibilitychange. El detalle `laboratorios/[id]` carga al entrar a un espacio
  y escucha realtime; no tiene polling de datos ni foco. `useSessionValidation`
  sigue validando autenticación al recuperar foco, y el provider revalida su
  configuración: ninguna de esas consultas es una recarga del laboratorio.

En Flutter, el minimapa del ticket superpone los estados técnicos vivos que
traen sus items sobre el layout cacheado. Los eventos del equipo y del espacio
invalidan ese detalle aunque el ticket padre no cambie de versión. MiniPlano y
LabMapView comparten estado_presentacion.dart: activo verde, falla rojo,
reparación ámbar y reparado teal. Los resultados de una solicitud no sustituyen
el estado técnico. Una lectura servida desde la caché de tickets tampoco
invalida una petición realtime pendiente: esa carrera podía ocultar un ticket
nuevo hasta el refresh manual.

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

El ciclo de datos mantiene el intervalo de 1 s y ejecuta como máximo un tick a
la vez. Si el anterior sigue activo, descarta ese disparo; no forma una cola.
`ticksSkipped` en `/metrics` cuenta todas las omisiones y el warning se
muestrea cada 30 s. `finally` libera el guardia también ante fallos. Se conserva
`setInterval` con guardia: encadenar `setTimeout` añadiría un segundo completo
después de cada ejecución.

Las revocaciones tienen un sondeo propio cada 1 s, también con guardia de una
sola ejecución. El tick de datos pide ese mismo sondeo antes de drenar; ambos
comparten la promesa del sondeo en curso, sin duplicar consultas ni claims.
Ese sondeo reclama y registra tareas de fan-out, pero **no espera acks**. Por
eso un tick lento de sockets/FCM o un cliente que no confirma no impide
descubrir controles nuevos de sesión, principal o tenant en el siguiente sondeo.

Cada tarea emite a todos sus sockets en paralelo, con ventanas de ack de 2 s
que comienzan juntas, y desconecta cada socket al recibir su ack o vencer el
plazo. Cincuenta sockets sin ack consumen aproximadamente 2 s de espera, no
100 s. Una revocación creada durante ese fan-out normalmente se emite en el
siguiente sondeo (hasta ~1 s) y desconecta tras hasta otros 2 s si tampoco
recibe ack. Los tiempos de BD/transporte siguen siendo dependencias de esos
plazos; no se promete un SLA absoluto ante su indisponibilidad. RENEW continúa
sin emitir `session.revoked`, desconecta solo la sesión antigua y registra
`ackedAt=null`.

Los claims de sesión, principal y tenant usan `updateMany` con controlId y
estado PENDING o PROCESSING con lease vencido. Solo `count === 1` autoriza el
fan-out; incrementar attempts y asignar el lease son parte del mismo CAS.
Las tareas activas se rastrean por journal/controlId y renuevan su lease de
15 s cada 5 s mientras terminan acks y persistencia. La transición a PROCESSED
también exige PROCESSING y el mismo leaseOwner. Un error deja el lease para
recuperación, sin detener el sondeo. Los claims de EventDelivery y
SocketAcceptance conservan `FOR UPDATE SKIP LOCKED`; no hay migraciones.

El drenado de sockets tiene presupuesto cooperativo de **600 ms** y hasta
**8 tandas de 25 entregas**. Consulta los datos de DomainEvent por tanda,
despacha hasta 8 grupos independientes a la vez y conserva ejecución secuencial
dentro de cada grupo `(destinationKey, orderingKey)`. Cada claim de emisión
solo obtiene el primer frame pendiente de cada grupo; esos grupos pueden
emitirse en paralelo. Se mantiene la exclusión de PROCESSING vigente y el
FIFO tanto al despachar como al emitir. Los lotes esperan a que todas sus
operaciones se asienten antes de propagar un error: una escritura/reset
fallida no libera el guardia ni permite cerrar Prisma mientras otra fila
sigue escribiéndose.

El presupuesto decide si se empieza trabajo nuevo; **no aborta un HTTP que ya
empezó**. Ese HTTP conserva su timeout de fallo de 5 s. Antes de iniciar cada
request se exige un margen mínimo de 25 ms. Si reclamar o leer DomainEvent
agota el presupuesto, las filas que no llegaron a HTTP vuelven a PENDING con
availableAt inmediato, lease liberado y el incremento de attempts devuelto,
siempre condicionando por leaseOwner/PROCESSING. Esto no crea errores,
backoff ni DEAD_LETTER. `dispatchDeferred` cuenta estos aplazamientos. Los
campos inmutables necesarios del evento se conservan en una caché acotada de
200 entradas: así una lectura de BD mayor que el presupuesto no se repite
indefinidamente antes de cada intento. No se conserva un lease entre ticks
por esta preparación; reiniciar el proceso solo descarta esa caché.

SIGTERM/SIGINT y `close()` detienen ambos intervalos y el logger. El cierre
idempotente espera el tick, el sondeo y los fan-outs antes de cerrar
Socket.IO/HTTP y desconectar Prisma. HTTP sigue disponible para los POST
internos durante esa espera y `/readyz` permanece en 503. El plazo total por
defecto es **30 s**, configurable con `CF_WORKER_SHUTDOWN_TIMEOUT_MS` (positivo,
en milisegundos). Si vence, se registra `shutdown deadline exceeded`, se
cierran conexiones y temporizadores y se fuerza salida con código 1 para no
colgar `node --watch`. El siguiente proceso recupera claims inconclusos al
vencer sus leases; el cierre normal no interrumpe trabajo sano dentro del plazo.

Las regresiones están en `test/tick.integration.test.js` y
`test/review-regressions.integration.test.js`, dentro de `apps/realtime-worker`.
Incluyen 50 clientes reales sin ack con controles nuevos durante el fan-out,
sesión nueva mientras tres sockets retienen acks, lectura real
`pg_sleep(0.61)` con dos eventos FIFO, 500 grupos independientes, carreras CAS,
apagado normal y proceso bloqueado con plazo configurable. El test de carga
admite hasta 8 ticks para 500 entregas (la base necesita 3 con BD local limpia),
sin fijar un tiempo absoluto frágil, y exige cero reintentos. Los probes
reportan duración, p50/p95 y número de ticks después de VACUUM ANALYZE.

## Límites conocidos

- **Mantener una sola instancia del worker para el fan-out.** El CAS impide
  que dos lectores reclamen simultáneamente la misma revocación. El journal
  sigue siendo global y los sockets locales: el proceso ganador solo
  desconecta los suyos y puede marcar PROCESSED antes de que otro proceso
  aplique el control a los suyos. Escalar necesita difusión/coordinación entre
  workers, no una migración para corregir el claim.
- **El presupuesto de datos es cooperativo.** Una consulta, poda o petición
  HTTP ya iniciada puede exceder 600 ms; también FCM puede prolongar el tick
  de datos. Eso omite ticks de datos, pero no bloquea el sondeo independiente
  ni los fan-outs de revocaciones. Una BD bloqueada sí puede detener el
  sondeo de controles y la persistencia hasta recuperarse.
- **Los leases conservan semántica de reintento, no exactly-once.** Una caída
  después de emitir pero antes de persistir puede repetir efectos. Los
  fan-outs activos renuevan sus leases, pero si el proceso se bloquea más de
  15 s, otro proceso podría reclamar el lease vencido. CAS protege el claim
  inicial y la finalización por dueño; no hace transaccional el socket.
  El despliegue soportado sigue siendo una instancia.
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
