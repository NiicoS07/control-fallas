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

## Reversión operativa

1. Respaldar la base completa y detener web/worker/escritorios durante el cambio.
2. Ejecutar con `ON_ERROR_STOP=1` el archivo
   `prisma/rollback/20261109010000_credential_per_laboratory.sql`.
3. Restaurar coordinadamente la versión previa de las aplicaciones y del schema
   Prisma. El script quita triggers/campos nuevos, restaura asignaciones anteriores
   solo si equipo y credencial sobreviven **y la ubicación no cambió**, y deja
   equipos nuevos/movidos sin asignar para revisión de soporte. Conserva tickets,
   contraseñas y estados actuales; vuelve a incrementar epochs y encolar revocaciones.
4. Conservar las tablas de respaldo para auditoría. Prisma no ofrece rollback de
   migraciones exitosas: reconciliar su registro `_prisma_migrations` de forma
   controlada antes de cualquier despliegue posterior. Para volver a aplicar esta
   misma migración, archivar/quitar las dos tablas de respaldo y retirar su registro
   exitoso exacto después de verificar que se ejecutó la reversión; no usar
   `migrate resolve --rolled-back` sobre una migración exitosa.

La prueba `test:credencial-laboratorio-migracion` crea una base separada en el Docker
**efímero** indicado por `CREDENTIAL_TEST_CONTAINER`, despliega las migraciones
anteriores, siembra los casos límite y verifica la migración y su reversión. Sin
ese contenedor explícito la prueba se omite; nunca toca una base externa por defecto.
