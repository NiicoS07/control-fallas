# Mantenciones programadas

El administrador planifica desde la web. El ticket usa `tipo=MANTENCION` y
`mantencionProgramada=true`; período, descripción, categoría y laboratorio son
obligatorios. Se congela la lista de equipos al crear: agregar equipos al
laboratorio después no amplía silenciosamente el trabajo. Al convertir una
solicitud se conserva su lista exacta de equipos, aun con alcance completo.

`mantencionProgramada=false` conserva íntegramente los tickets MANTENCION
anteriores y su flujo histórico. No se rellenan resultados ni se cambia estado
técnico, asignado o bitácora de esos tickets. El escritorio deja de crear
MANTENCION. La ruta docente responde 400 con explicación; el endpoint nuevo exige
ADMIN. Mouse/Teclado vuelven a FALLA por nombre exacto en todos los tenants,
incluidos tipos de usuario con esos nombres; no se renombra ni elimina nada.
Los demás tipos históricos MANTENCION se conservan y el admin puede reclasificarlos
como FALLA al editar. El seed base usa FALLA para Mouse/Teclado.

## Participación y ejecución

`MantencionAsignacion` tiene PK (tenant, ticket, usuario), FK compuestas, nombre
congelado y fecha. Solo soporte toma/deja una mantención abierta; no toca el
asignado único de fallas/solicitudes. Admin y todo soporte del tenant la ven.
Admin y participantes comentan; otros soportes solo leen. Al dejar se conserva
el historial y los resultados ya registrados. Con cero participantes vuelve a
PENDIENTE sin reiniciar resultados.

La ejecución usa `/api/tickets/items/:id/resultado` y la versión del item vista
por el cliente. Dos escrituras concurrentes sobre el mismo equipo no se
sobrescriben: el perdedor recibe 409 «Ya lo marcó X» con nombre y versión actual.
La precondición permanece durante los reintentos Serializable. Cada resultado
incrementa además la versión del ticket para serializarse contra dejar,
cancelar, cerrar, editar y la ejecución del último equipo por otro soporte.
Una falla derivada abierta impide resolver/reintentar ese equipo hasta cerrarla.
Los resultados no alteran estado técnico; una falla derivada sí usa el flujo
normal de FALLA.

## Cierre y conversión

Al quedar todos APLICADO/OMITIDO se cierra automáticamente en la misma
transacción del último resultado. Cada omitido ya exige detalle; el comentario
sistemático de cierre explicita las omisiones y la bitácora conserva sus motivos.
Admin puede cerrar antes: exige comentario si quedan pendientes, con falla u
omitidos. Se crea un registro MANTENCION a nivel de laboratorio con categoría,
descripción, período y resumen del avance. Cancelar conserva resultados y
participantes, deja comentario sistemático y no crea un registro de trabajo.
No se ofrece reapertura del nuevo flujo: se planifica otro ticket si corresponde.

Convertir crea una mantención y cierra la solicitud original atómicamente, solo
si está abierta y todos sus equipos siguen PENDIENTE. No se llama al cierre de
solicitud, que exige ejecución y generaría un registro ficticio. Se conservan
resultados PENDIENTE del origen, se registra «Convertida en mantención #N» con
ruta al detalle y se emite TicketChanged(closed) del origen junto al evento
created de la mantención en una única llamada al outbox (ordinales únicos).
La auditoría registra scheduledMaintenance.create con el commandId. El enlace
compuesto usa un tenant de origen nullable separado y ON DELETE SET NULL:
borrar el origen anula ambos campos, nunca el tenant de la mantención.

Los comandos nuevos usan withIdempotency, transacción Serializable y un
savepoint local: un ApiError revierte el trabajo del comando antes de guardar
la respuesta idempotente. Los eventos incluyen scopes/queryKeys de todos los
participantes antes y después de una asignación; quienes dejan reciben el cambio.
La creación avisa por push a soporte activo; el chat a los demás participantes.

## Despliegue y reversión

Respaldar Postgres y coordinar web, worker y aplicaciones. Aplicar
`prisma migrate deploy` con `20261109020000_mantenciones_programadas`, generar
cliente Prisma y desplegar los lectores/escritores nuevos. Verificar catálogo,
tickets históricos, lista móvil y creación/cierre de una mantención de prueba.
No tocar contenedores ni bases de usuario al ejecutar las pruebas: usar Docker
efímero con puerto/clave aleatorios, NEXTAUTH_SECRET efímero y eliminarlo al acabar.

Con procesos detenidos y respaldo tomado, ejecutar con ON_ERROR_STOP:

```sh
psql -X -v ON_ERROR_STOP=1 "$DATABASE_URL" -f prisma/rollback/20261109020000_mantenciones_programadas.sql
```

La reversión se niega si existen tickets programados: hay trabajo que la versión
anterior no sabe interpretar. En ese caso usar restauración coordinada del
respaldo y exportar primero el trabajo posterior; no borrar tickets para forzar
la reversión. Si no hay programadas, elimina solo el modelo nuevo y restaura la
clasificación exacta respaldada por id+tenant, sin pisar tipos renombrados o
reclasificados después. Repetir el rollback no tiene efectos.

Para reaplicar tras rollback exitoso, archivar la tabla
`mantencion_programada_tipos_backup` y la fila exitosa exacta de
`_prisma_migrations` en un schema nuevo por ciclo, retirar solo esa fila activa
y desplegar de nuevo, siguiendo el procedimiento transaccional de
`docs/credencial-por-laboratorio.md`. No usar `migrate resolve --rolled-back`
sobre migraciones exitosas ni borrar respaldos para evitar colisiones.

Se impide borrar un usuario con asignaciones históricas (409 claro; se puede
desactivar la cuenta) y un laboratorio con mantenciones programadas, para no
perder nombres ni dejar un cierre apuntando a una sala inexistente. Una categoría
desactivada se conserva en una mantención existente; cambiarla exige elegir una
categoría activa.

## Conversión definitiva (R1)

Una solicitud con una mantención derivada ya no se puede reabrir, ejecutar,
marcar, cerrar, editar ni reconvertir, aunque su estado se altere por otra vía.
Todas las guardas consultan las derivadas sin filtrar su estado y responden 409
«Esta solicitud se convirtió en la mantención #N», con el id y enlace. Web y móvil
muestran ese enlace y ocultan las acciones del origen. Si la mantención se
cancela, la solicitud sigue convertida: el administrador crea otra mantención
independiente cuando corresponda.

La conversión bloquea la fila de origen (FOR UPDATE) dentro de Serializable y
comprueba la conversión antes de validar estado/resultados. El índice único
parcial `Ticket_tenantId_solicitudOrigenId_unique`, de la migración
`20261109030000_solicitud_conversion_unica`, impide duplicar el vínculo incluso
desde otro escritor. Dos conversiones simultáneas: una confirma; la otra
reintenta con una instantánea nueva y obtiene el mismo 409 con la ganadora.
Si existen vínculos duplicados anteriores, la migración se niega a continuar sin
eliminar datos: se deben revisar antes del despliegue.

Para revertir ambas migraciones, detener aplicaciones/worker, respaldar y retirar
primero el índice con
`prisma/rollback/20261109030000_solicitud_conversion_unica.sql`; luego seguir la
reversión del modelo programado anterior. Ninguno de los scripts reabre orígenes
ni elimina mantenciones. Reaplicar exige el mismo archivado del registro exitoso
de Prisma explicado en el procedimiento de despliegue.

## Integración con la retirada de requerimientos

Se integró `main` (`f659a60`, retirada de `chore/quitar-requerimientos`) mediante
merge en la rama de mantenciones, conservando los commits ya revisados. Los dos
conflictos reales se resolvieron así:

- `apps/web/package.json`: conservar los scripts nuevos de mantenciones y quitar
  únicamente los scripts de requerimientos que retira esa rama.
- `apps/web/src/app/api/laboratorios/[id]/route.ts`: conservar la guarda de
  credencial/equipos y de mantenciones programadas de esta rama; aceptar la
  retirada de las referencias de requerimientos. No eliminar la guarda de
  bitácora/historial que permanezca en la rama de retirada.

Las referencias restantes a respuestas del módulo retirado son deliberadas:
el modelo y las guardas de borrado conservan las filas históricas y sus pruebas.
No quedan acciones de autorización, claves realtime, fixtures de permisos ni
enlaces de navegación activos del módulo retirado. El menú Mantenciones conserva
registro, panel y programadas; crear programadas y gestionar categorías siguen
reservados a ADMIN, tanto en navbar de escritorio como móvil.

Validación sobre el resultado de la integración:

- Web: los 56 scripts `test:*` restantes, 564 tests, sin fallas ni omitidos;
  `npx tsc --noEmit` sin errores.
- Realtime-worker: 38 tests; escritorio: 94 tests y typecheck sin errores.
- Flutter: 194 tests; analyze conserva 128 infos, sin errores ni warnings.
- La carpeta contiene exactamente 29 migraciones SQL, no 31: las 27 anteriores
  y las nuevas `20261109020000` / `20261109030000`, sin timestamps repetidos.
  `prisma migrate deploy` aplicó las 29 desde cero en Postgres efímero. Otra base
  efímera recibió primero las 27 anteriores, datos legacy y catálogos de dos
  tenants; el despliegue 27→29 conservó el ticket y el tipo personalizado,
  reclasificó Mouse/Teclado por tenant e instaló el índice único de conversión.
  Un segundo despliegue no encontró migraciones pendientes. Las suites incluyen
  además la reversión del modelo y el rechazo de conversiones duplicadas.

## Chat móvil abierto durante la conversión (R2)

Las recargas del chat, tanto legacy como programado, actualizan una única
instantánea de ticket junto a los comentarios. Permisos, título, estado y aviso
de conversión leen esa instantánea y no el argumento inicial del widget. Si se
convierte una solicitud mientras el chat está abierto, una invalidación realtime
retira el campo de escritura y muestra el aviso con enlace a la mantención.
Los detalles legacy y programado ya sustituyen su `_ticket` al recargar y no
requirieron cambios adicionales. Las regresiones de widget cubren conversión,
cancelación de una falla y cierre de una mantención con el chat ya abierto.
