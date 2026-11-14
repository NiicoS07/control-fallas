# Sesiones activas

`user_sessions` registra las sesiones `USER` de web (NextAuth), login móvil bearer y renovación. No guarda IP. La etiqueta se deriva del User-Agent; `ultimaActividadEn` se actualiza al consultar la lista y al renovar. Una renovación marca la fila anterior como reemplazada y mantiene una única fila visible. Las sesiones vencidas se excluyen de la consulta; su limpieza física puede hacerse con `DELETE FROM user_sessions WHERE "venceEn" < NOW() - INTERVAL '30 days'`.

La migración es `20261114090000_user_sessions`; su SQL de rollback está en `prisma/rollback/20261114090000_user_sessions.sql`.

## Aplicación

1. Respaldar la base y verificar restauración en una copia reciente.
2. Ensayar `npx prisma migrate deploy` en esa copia y validar login, renew y `/api/perfil/sesiones`.
3. En ventana de mantenimiento, pausar web y realtime worker para evitar cambios concurrentes del esquema.
4. Aplicar `npx prisma migrate deploy`, desplegar web y worker compatibles, y reanudar ambos.
5. Confirmar health checks, login web y móvil, renovación y cierre remoto de sesión.

## Rollback

Pausar web y worker. Si el despliegue de código debe revertirse, primero restaurar el respaldo si hay datos de sesión que conservar; alternativamente ejecutar el SQL de rollback, que elimina todas las filas de `user_sessions`. Luego desplegar la versión anterior y reanudar servicios. El rollback no revierte las filas de `SessionRevocation` creadas por cierres manuales.
