# Sesiones activas

`user_sessions` registra las sesiones `USER` de web (NextAuth), login móvil bearer y renovación. No guarda IP. La etiqueta se deriva del User-Agent; `ultimaActividadEn` se asigna al crear o renovar una sesión, y la interfaz presenta esa fecha como inicio o renovación. Una renovación marca la fila anterior como reemplazada; la lista filtra las filas revocadas o vencidas. El usuario solo puede consultar o cerrar sesiones de su principal y tenant. `DELETE` no permite cerrar la sesión actual (409); para cerrar la sesión actual se usa logout. Los cierres manuales insertan una `SessionRevocation` con razón `LOGOUT`, para que realtime notifique a los clientes, y dejan auditoría `SESION_CERRADA` sin tokens.

Las sesiones vencidas se excluyen de la consulta; su limpieza física puede hacerse periódicamente con `DELETE FROM user_sessions WHERE "venceEn" < NOW() - INTERVAL '30 days'`.

La migración es `20261114090000_user_sessions`; su SQL de rollback está en `prisma/rollback/20261114090000_user_sessions.sql`. El registro al autenticar o renovar es best-effort y ocurre después de confirmar la respuesta: si la tabla no existe, login, renovación y logout siguen funcionando. Mientras falte la tabla, los tres endpoints del perfil responden HTTP 503 con «Función no disponible hasta aplicar la migración».

## Orden de despliegue

La migración puede aplicarse antes o después del código. Si el código llega primero, el registro se omite de forma segura y la sección del perfil informa que la función está temporalmente no disponible. Al aplicar la migración después, los inicios de sesión y renovaciones siguientes comenzarán a registrarse; las sesiones existentes no se pueden reconstruir retroactivamente.

## Aplicación

1. Crear un respaldo y comprobar que se puede restaurar en una copia reciente.
2. Ensayar `npx prisma migrate deploy` en esa copia. Probar login web y móvil, renovación, consulta del perfil, cierre individual y cierre de otras sesiones; revisar los eventos realtime y la auditoría.
3. Aplicar la migración antes o después de desplegar el código. Si se despliega primero, confirmar que login, renew y logout siguen respondiendo correctamente y que los endpoints del perfil entregan HTTP 503 con un mensaje legible hasta que exista la tabla. No es necesario pausar web ni realtime worker: la migración es aditiva.
4. Confirmar health checks, revisar que nuevas sesiones aparezcan en el perfil, verificar renovación y cierre remoto en dos dispositivos, y comprobar el aviso «Cerrada desde otro dispositivo».

## Rollback

Si solo se revierte el código, `user_sessions` puede permanecer sin afectar la versión anterior. Para retirar también la migración, respaldar primero y ejecutar el SQL de rollback; este elimina todas las filas de `user_sessions`. El rollback no revierte las filas de `SessionRevocation` creadas por cierres manuales. La versión con la sección activa debe volver a desplegarse únicamente cuando la migración esté aplicada.
