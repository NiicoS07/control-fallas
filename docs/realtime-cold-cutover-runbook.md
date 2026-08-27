# Realtime cold cutover runbook

Este procedimiento es fail-forward y no reintroduce Firebase realtime, dual publish ni datos legacy. El reset destruye `public`; `ops` sobrevive y conserva identidad, permiso y journal.

## Límites y roles

- Un DBA provisiona `ops.environment_identity` después de verificar el destino por un canal independiente.
- Un operador distinto crea el permiso one-shot.
- El ejecutor consume el permiso antes del reset y mantiene un advisory lock de sesión hasta terminar.
- Cualquier fallo después de consumir el permiso deja `recovery_required=true`. No se crea otro permiso ni se intenta rollback de datos: se corrige hacia adelante.

No ejecutar estos comandos contra Azure/producción sin autorización explícita para el host, base, usuario, fingerprint y generación exactos.

## 1. Identidad externa

Construir primero la imagen inmutable y crear `ops` sin tocar `public`:

```bash
docker compose --profile cutover build migrate
docker compose --profile cutover run --rm migrate bootstrap-ops
docker compose --profile cutover run --rm migrate fingerprint
```

`bootstrap-ops` ejecuta `acceptance/ops-bootstrap.sql` statement por statement, compara la firma de objetos de `public` antes/después y falla si cambia. Es idempotente y no depende de que Prisma migrations ya haya creado `ops`.

Calcular la huella desde una conexión de solo lectura:

```sql
SELECT encode(
  digest(
    coalesce(inet_server_addr()::text, 'local-socket') || ':' || coalesce(inet_server_port(), 0) ||
    '/' || current_database() || '?user=' || current_user,
    'sha256'
  ),
  'hex'
) AS database_fingerprint;
```

`pgcrypto` es solo una comodidad para el cálculo manual; `cf_migrate` usa SHA-256 local y no depende de la extensión. Tras verificar el destino, el DBA inserta una sola identidad:

```sql
INSERT INTO ops.environment_identity
  (singleton, environment_name, database_fingerprint, reset_generation)
VALUES (TRUE, '<environment>', '<64 lowercase hex>', 0);
```

Configurar `CF_ENVIRONMENT_NAME` y `CF_EXPECTED_DB_FINGERPRINT`, luego ejecutar únicamente inspección:

```bash
docker compose --profile cutover run --rm migrate
```

Debe devolver `ready`; `recovery_required`, mismatch o identidad ausente bloquean.

## 2. Gates no destructivos

```bash
npm run typecheck:realtime-server
npm run test:tenancy
npm run test:firebase-boundary
npm run acceptance:preflight
docker compose config --quiet
```

Materializar un bundle sellado desde el root explícito de artefactos. El comando genera `bundle-lock.json` con SHA-256 por archivo y elimina la dependencia de paths implícitos:

```bash
node acceptance/materialize-manifest-bundle.mjs \
  --source-root="$TRAYCER_ARTIFACT_ROOT/realtime-websocket-migration/acceptance-manifest" \
  --output-root="$PWD/.acceptance-manifest"
export ACCEPTANCE_MANIFEST_ROOT="$PWD/.acceptance-manifest"
```

Validar el manifiesto regenerado. El validador falla deliberadamente con `DRAFT07_SCHEMA_INVALID` mientras catálogo/schema sean incompatibles, y luego con `TENANCY_MANIFEST_STALE` mientras no existan dos tenants y routing tenant-qualified:

```bash
npm run acceptance:manifest -- \
  --bundle-root="$ACCEPTANCE_MANIFEST_ROOT" \
  --run-negative-fixtures \
  --semantic-runner="$PWD/acceptance/full-semantic-runner.mjs" \
  --evidence-dir="$PWD/evidence" \
  --output evidence/semantic-validation.json
```

Hoy `full-semantic-runner.mjs` aún no existe porque faltan el runner/evidence baseline y el contrato base ni siquiera valida. `--run-negative-fixtures` nunca aprueba por contar IDs: exige runner+evidence, ejecuta las 32 fixtures como procesos reales y compara exactamente sus códigos. Hasta materializar ese runner cerrado, devuelve `SEMANTIC_FIXTURE_RUNNER_REQUIRED` y `evidenceComplete:false`.

No usar `--allow-stale-pretenancy` para aprobar un cutover; existe solo para diagnosticar los schemas históricos. Un root ausente devuelve `MANIFEST_BUNDLE_ROOT_REQUIRED`; un archivo ausente, `MANIFEST_BUNDLE_FILE_MISSING`, nunca un `ENOENT` sin clasificar.

## 3. Permiso one-shot

La siguiente generación debe ser exactamente `reset_generation + 1`:

```bash
docker compose --profile cutover run --rm migrate \
  authorize --generation=<N>
```

El permiso expira en 15 minutos por defecto, queda ligado a environment+fingerprint+generation y no es reutilizable. Si expira sin consumirse, un nuevo `authorize` reemplaza la fila y conserva el snapshot anterior en `ops.reset_permit_audit`; un permit aún activo o consumido no se reemplaza.

## 4. Reset, migrate y seed

Construir la confirmación literal, sin variables no resueltas:

```text
RESET:<environment>:<fingerprint>:<generation>
```

Con autorización destructiva vigente:

```bash
docker compose --profile cutover run --rm migrate \
  execute --generation=<N> --allow-destructive
```

El entrypoint de la imagen siempre usa dependencias y Prisma Client generados durante build, incluso cuando Compose reemplaza `command`. El ejecutor verifica identidad observada y externa, confirmación, generación, permiso y lock; consume el permiso; resetea solo `public` con cuatro statements independientes; despliega migraciones; ejecuta seed base y seed acceptance; exige dos tenants activos con catálogos clonados. `ops.cutover_runs` registra fase y heartbeat periódico mientras valida que la sesión todavía posee el advisory lock.

## 5. Readiness y smoke público

Arrancar servicios y exigir `healthy/ready`. Todo smoke exterior usa únicamente HTTPS/WSS:

```bash
npm run acceptance:smoke
npm run acceptance:cross-tenant
```

El smoke cross-tenant se ejecuta en ambas direcciones y exige que HTTPS/WSS tengan el mismo host. REST GET y PUT idempotente deben responder 404 con `NOT_FOUND`; el owner legítimo lee antes y después y su snapshot debe ser idéntico. Socket debe rechazar subscribe con `accepted:false`, `reason:NOT_FOUND` y sin `canonicalScope`; timers/listeners/socket se limpian en success, timeout y `connect_error`.

`/internal/events` jamás se publica en Nginx. `/ws/health` es readiness sanitizado; `/metrics` permanece solo en la red interna.

## 6. Soak y criterios de aceptación

Antes de T0 sellar oracle, baseline y hashes. El runner debe producir exactamente:

- 271 intentos HTTP físicos, 201 commits y 210 command outcomes.
- 355 DomainEvents y 2269 deliveries, ahora tenant-qualified.
- `missing=[]`, `extra=[]`, hashes exactos y `crossAudienceDeliveries=0`.
- Evidencia de auth/session, fault checkpoints, QR, FCM data-only, Android lifecycle y aislamiento entre ambos tenants.

Guardar `result.json`, `expanded-requests.json`, `timeline.jsonl`, expected/actual events, expected deliveries, semantic validation, reconciliation y report. Un output ausente bloquea.

## 7. Placeholder de telemetría (capstone)

No se instala una plataforma de alertas para este cutover. El placeholder
operativo es el endpoint interno `GET /metrics` del worker
`cf_realtime_worker`; Nginx no lo publica. La consulta debe hacerse desde la
red Docker y el resultado debe guardarse junto con la evidencia del smoke:

```bash
docker compose exec realtime-worker node -e "fetch('http://localhost:3001/metrics').then(async r => { if (!r.ok) process.exitCode=1; console.log(await r.text()) })"
docker compose exec realtime-worker node -e "fetch('http://localhost:3001/ws/health').then(async r => { if (!r.ok) process.exitCode=1; console.log(await r.text()) })"
```

El JSON de métricas contiene contadores de `accepted`, `rejected`, `emitted`,
`retries`, `revocations`, `dispatched`, `dispatchRetries`,
`dispatchDeadLetter` y `backlog` por `sink`/`status`. Es suficiente para la
presentación: capturar una muestra antes y otra después del smoke y comprobar
que `readyz` responde `ready`, que no crecen inesperadamente los pendientes o
dead letters y que no aparece un error de credenciales FCM con backlog.
`/metrics` no contiene tokens, payloads ni datos de usuarios.

Si cualquiera de estas señales empeora de forma sostenida, aplicar el rollback
de la siguiente sección. Este placeholder no equivale a alertas automáticas;
una integración con monitoreo externo queda fuera del alcance del capstone.

## 8. Enable y rollback operativo

Enable:

1. Confirmar materialización Socket activa, dispatcher corriendo y ledger/emitter canary ready.
2. Publicar config `socket` con `configVersion` monotónica y `effectiveAt` futuro.
3. Observar backlog, lag, retries, dead letters, clientes stale, revocación y readiness.

Rollback producer-before-consumer:

1. Publicar `rest_only` con versión mayor y `effectiveAt` futuro.
2. Mantener materialización/dispatch hasta `effectiveAt` para no cortar eventos en vuelo.
3. En `effectiveAt`, detener materialización Socket; clientes desconectan y resync por REST.
4. Mantener Next y REST disponibles; no reactivar Firebase realtime ni hacer replay al re-enable.
5. Corregir hacia adelante y exigir resync REST antes de volver a `socket`.

Alertar al menos por readiness 503, backlog/lag creciente, retries/dead letters, FCM credentials ausentes con backlog materializado, clientes config stale y journals de revocación fuera del SLA de 60 s.

## 9. Seguimiento no bloqueante

Antes de la entrega final, ampliar el smoke cross-tenant a `tickets` y
`ticket-items` (lectura, mutación idempotente y suscripción Socket en ambas
direcciones). El script espera por tenant `ACCEPT_TENANT_{A,B}_TICKET_ID` y
`ACCEPT_TENANT_{A,B}_TICKET_ITEM_ID`, además de las fixtures de equipos ya
existentes. Los `TicketItemChanged` se suscriben mediante el scope Socket del
ticket propietario, ya que no existe una sala pública por item. Esta
ampliación no bloquea el cierre de este ticket.
