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
