# Credencial de escritorio por laboratorio

Cada `CredencialDocente` pertenece a un laboratorio del mismo tenant mediante
`laboratorioId`, FK compuesta y unicidad `(tenantId, laboratorioId)`. Un laboratorio
puede no tener credencial; crear uno no crea usuarios automáticamente. `NULL` queda
reservado a credenciales heredadas o desvinculadas pendientes de asignación.

La credencial accede a **todos** los equipos actuales de su laboratorio, incluidos
estudiantes, proyectores y equipos incorporados después. No necesita un PC con rol
`DOCENTE`, ni siquiera equipos para abrir el laboratorio. Los roles físicos y slots
del plano siguen existiendo. `Ticket.reportadoPor` no cambia: consultar, conversar
y reabrir fallas anteriores sigue dependiendo de quién reportó, incluso después de
una desvinculación. Agregar equipos a un ticket es un reporte nuevo y exige que
pertenezcan al laboratorio actual. Reabrir solicitudes sigue reservado a soporte/admin.

## Proyección temporal y concurrencia

`Equipo.credencialDocenteId` y su relación Prisma se conservan como **proyección
exclusivamente derivada**, para DTOs/eventos existentes y una reversión segura.
Los endpoints de equipos rechazan asignarla. Los triggers PostgreSQL la completan
al crear/mover equipos y al asignar/desvincular credenciales; una escritura directa
contradictoria también se corrige. No otorga permisos: REST y realtime consultan la
pertenencia al laboratorio, dentro del tenant.

Ambos escritores serializan sobre la fila del laboratorio, con una escritura MVCC
sin modificar su `version` ni datos visibles. Un lock por sí solo no refresca un
snapshot Serializable: la escritura obliga a abortar/reintentar al contendiente
obsoleto. `withIdempotency` reconoce también SQLSTATE `40001`/`40P01` expuestos por
Prisma como `P2010` en consultas raw, y el SQLSTATE explícito del conector cuando
un deadlock dentro de un trigger llega como `PrismaClientUnknownRequestError`. La proyección no dispara versiones/eventos de
equipo por sí sola; el comando de credencial emite su evento y revoca las sesiones.
La eliminación de esta columna se difiere a otra migración.

## Migración `20261109010000_credential_per_laboratory`

Se ejecuta en una transacción y no borra credenciales, tickets ni columnas. Conserva
identidades/epochs originales y asignaciones/localizaciones de equipos en
`credential_lab_migration_credentials` y `credential_lab_migration_equipment`.
No copia contraseñas a las tablas de respaldo.

- Equipos de una credencial íntegramente en un único laboratorio: se vincula a él.
- Sin equipos: huérfana, motivo `SIN_EQUIPOS`.
- Varios laboratorios: huérfana, `VARIOS_LABORATORIOS`; no se elige uno arbitrariamente.
- Equipos sin laboratorio, en aula, o mezcla con equipos ubicados: huérfana,
  `SIN_LABORATORIO`.
- Varias credenciales candidatas al mismo laboratorio: gana la activa más antigua
  (`createdAt`, desempate `id`). Las restantes quedan huérfanas con
  `LABORATORIO_CON_OTRA_CREDENCIAL`. Su estado activo/inactivo se conserva.

Las huérfanas activas pueden iniciar sesión y consultar sus tickets, pero no leer
ni reportar equipos hasta que soporte/admin las asigne. Se incrementan `authEpoch`
y `version` de todas las credenciales y se encolan revocaciones `RESET`: **soporte
debe volver a ingresar las credenciales de los escritorios una vez tras desplegar**.
Desplegar servidor, worker y escritorio coordinadamente; un escritorio antiguo
continúa dependiendo de que el laboratorio tenga algún equipo en su snapshot.

## Administración y aislamiento

`/admin/credenciales` lista todos los laboratorios, con/sin credencial, y permite
crear (descripción = nombre del laboratorio), asignar huérfanas, restablecer clave,
activar/desactivar y desvincular. Busca por laboratorio/usuario y filtra por
laboratorio. Los cambios de acceso o contraseña invalidan sesiones. Para borrar un
laboratorio con credencial hay que desvincularla primero; no se pierde su historial.

Login y renovación devuelven `laboratorioId`, `laboratorio` y `equiposAsignados`
derivados de todos los equipos del laboratorio. Realtime permite scopes propios
de laboratorio/equipo y tickets reportados; niega rooms globales de mapa/tickets,
pisos y aulas a credenciales. Revalida rooms de equipos movidos antes de emitir.
Los planos se hidratan contra equipos del laboratorio y eliminan snapshots ajenos;
los DTOs de escritorio no anidan layouts de pisos u otros espacios. La app móvil
usa usuarios de soporte (`USER`) y no necesita cambios.

## Ventana de mantenimiento y despliegue

Con tablas grandes, ensayar primero sobre una copia reciente y dimensionar tiempo
y espacio libre. `ALTER TABLE "CredencialDocente"` toma `ACCESS EXCLUSIVE` hasta el
`COMMIT`; la migración copia **todo** `Equipo` (más el respaldo de credenciales),
crea sus índices y reescribe toda la proyección en una sola transacción. No usa
batches ni índices concurrentes. Hay costo de bloqueo, WAL, espacio de respaldos y
bloat; la transacción larga también puede aumentar el retraso de las réplicas. La
reversión también reescribe equipos y requiere la misma ventana. No ejecutar con
tráfico esperando que sea un cambio online.

Procedimiento desde la raíz del repositorio, con `DATABASE_URL` configurado por
operaciones para una conexión directa a Postgres (sin pool transaccional ni
parámetros de URL exclusivos de Prisma, para que también funcione con `psql` y
`pg_dump`) y un destino seguro para el backup:

1. Hacer un backup completo (`pg_dump --format=custom`) y comprobar que puede
   restaurarse. Ensayar migración, rollback y reaplicación en una **copia aislada**;
   medir duración, espacio libre y WAL antes de fijar la ventana de mantenimiento.
2. Pausar web, worker y escritorios; esperar el fin de las transacciones en curso.
   Tomar el backup final o confirmar que el respaldo anterior y su recuperación
   cubren todos los cambios antes de comenzar.
3. Con las aplicaciones pausadas, ejecutar y comprobar éxito:

   ```sh
   npx prisma migrate deploy --schema=prisma/schema.prisma
   ```

4. Desplegar coordinadamente web, worker y escritorio compatibles, generar el
   cliente Prisma del esquema nuevo y reanudar los servicios. Si la migración
   falla, mantenerlos pausados y comprobar su transacción/registro antes de
   resolver o reintentar; no borrar una entrada fallida sin inspección.
5. Soporte reingresa una vez las credenciales de los escritorios y asigna las
   huérfanas revisadas desde `/admin/credenciales`; las contraseñas existentes no
   cambiaron. Validar un laboratorio vacío/sin PC docente y un reporte real antes
   de cerrar la ventana.

## Limitación conocida de invalidaciones realtime

Al mover un equipo de laboratorio A a B, la invalidación también alcanza la sala
del laboratorio A y la identidad anterior. Sus `queryKeys` identifican el
laboratorio B y su credencial, sin payload del equipo: es la transición de scopes
anteriores/nuevos prevista por el contrato. **Los IDs dentro del tenant no se
consideran confidenciales.** Esto no permite leer ni reportar equipos de B con la
credencial de A; las APIs y las suscripciones posteriores siguen autorizándose
contra el laboratorio actual. No se cambió este comportamiento.

## Reversión operativa

Mantener las aplicaciones pausadas y respaldar la base antes de revertir:

```sh
psql -X -v ON_ERROR_STOP=1 "$DATABASE_URL" \
  -f prisma/rollback/20261109010000_credential_per_laboratory.sql
```

El script quita triggers/campos nuevos, restaura asignaciones anteriores solo si
equipo y credencial sobreviven **y la ubicación no cambió**, y deja equipos nuevos
o movidos sin asignar para revisión de soporte. Conserva tickets, contraseñas y
estados actuales. Restaurar coordinadamente la versión previa de las aplicaciones
y del schema Prisma antes de reanudarlas.

Cada ejecución real de migración o rollback incrementa `authEpoch` y encola una
**nueva** revocación cuyo `controlId` incluye ese epoch. Nunca se borra el historial
de `principal_revocations`, tampoco sus filas `PROCESSED`. Una segunda ejecución
inmediata del rollback informa «ya revertida» y no cambia datos, epochs ni
revocaciones. Ante columnas parcialmente eliminadas, restos de triggers/funciones
o respaldos ausentes, falla con un mensaje de estado parcial/faltan respaldos y
revierte toda su transacción; corregir ese estado antes de continuar.

### Reaplicar después de una reversión exitosa

Prisma no deshace automáticamente su registro de una migración exitosa. Mientras
las aplicaciones siguen pausadas, archivar **ambas** tablas de respaldo y la fila
exitosa exacta de `_prisma_migrations`; retirar solo esa fila activa y terminada.
No ejecutar `migrate resolve --rolled-back` sobre una migración exitosa.

El siguiente bloque es para el primer ciclo. En ciclos posteriores, sustituir
**todas** las apariciones de `credential_lab_rollback_cycle_1` por un nombre nuevo.
`CREATE SCHEMA` sin `IF NOT EXISTS` impide sobrescribir un archivo anterior. El
bloque es atómico y comprueba el estado antes de mover/eliminar nada:

```sh
set -e
psql -X -v ON_ERROR_STOP=1 "$DATABASE_URL" <<'SQL'
BEGIN;
LOCK TABLE _prisma_migrations IN ACCESS EXCLUSIVE MODE;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_attribute
    WHERE attrelid = '"CredencialDocente"'::regclass
      AND attname IN ('laboratorioId', 'revisionAsignacion') AND NOT attisdropped) THEN
    RAISE EXCEPTION 'Ejecute y verifique el rollback antes de preparar la reaplicacion';
  END IF;
  IF EXISTS (SELECT 1 FROM _prisma_migrations
    WHERE finished_at IS NULL AND rolled_back_at IS NULL) THEN
    RAISE EXCEPTION 'Hay un intento fallido pendiente: inspeccionelo y resuelvalo primero';
  END IF;
  IF (SELECT count(*) FROM _prisma_migrations
    WHERE migration_name = '20261109010000_credential_per_laboratory'
      AND finished_at IS NOT NULL AND rolled_back_at IS NULL) <> 1 THEN
    RAISE EXCEPTION 'Se esperaba exactamente una migracion exitosa activa para archivar';
  END IF;
END $$;
CREATE SCHEMA credential_lab_rollback_cycle_1;
ALTER TABLE credential_lab_migration_credentials
  SET SCHEMA credential_lab_rollback_cycle_1;
ALTER TABLE credential_lab_migration_equipment
  SET SCHEMA credential_lab_rollback_cycle_1;
CREATE TABLE credential_lab_rollback_cycle_1.prisma_migration_record AS
  SELECT * FROM _prisma_migrations
  WHERE migration_name = '20261109010000_credential_per_laboratory'
    AND finished_at IS NOT NULL AND rolled_back_at IS NULL;
DELETE FROM _prisma_migrations
  WHERE id IN (SELECT id FROM credential_lab_rollback_cycle_1.prisma_migration_record);
COMMIT;
SQL
npx prisma migrate deploy --schema=prisma/schema.prisma
```

Comprobar que hay una nueva fila exitosa para esta migración, ningún intento
fallido pendiente y una nueva revocación por credencial; las revocaciones previas
siguen presentes. Después, seguir los pasos de despliegue coordinado y reingreso
anteriores. El rollback vuelve a funcionar después de esta reaplicación.

Si se intentó reaplicar con la versión defectuosa y quedó un intento **fallido**
por colisión de `controlId`, inspeccionar la base y los logs: esa migración tiene
`BEGIN/COMMIT` y debe haber deshecho su transacción. Confirmar el modelo anterior,
los respaldos archivados y ausencia de cambios parciales antes de marcar **solo
ese intento fallido** con:

```sh
npx prisma migrate resolve --rolled-back 20261109010000_credential_per_laboratory \
  --schema=prisma/schema.prisma
npx prisma migrate deploy --schema=prisma/schema.prisma
```

No borrar revocaciones ni omitir las nuevas para sortear una colisión.

La suite `test:credencial-laboratorio-migracion` crea bases separadas en el Docker
**efímero** indicado por `CREDENTIAL_TEST_CONTAINER`: verifica preservación de datos
posteriores/movidos y el ciclo real `migrate deploy → rollback → reaplicación →
rollback`, con single/none/multi/unplaced/mixed, empates e inactivas. Incluye el
rollback repetido sin efectos, historia `PROCESSED` retenida, epochs crecientes y
bookkeeping de Prisma sin intentos fallidos. Sin el contenedor explícito la prueba
se omite; nunca toca una base externa por defecto.
