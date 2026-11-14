# Nombres en el historial

Los registros conservan el nombre que se escribió al crearlos como snapshot para auditoría. Las vistas actuales resuelven por id el nombre vigente del usuario del mismo tenant; si la cuenta no existe, muestran el snapshot almacenado. `AuditLog.usuarioNombre` y `HistorialEquipo.responsable` permanecen como fueron escritos.

## Endpoints cubiertos

- `GET /api/tickets/[id]`: asignado, reportante, asignaciones y autores de comentarios.
- `GET /api/tickets/[id]/comentarios`: autores de comentarios.
- `GET /api/tickets`: reportante, asignado, asignaciones y autores de comentarios.
- `GET /api/tickets/recientes`: reportante y asignado.
- `GET /api/tickets/tablero?vista=reportes`: asignado.
- `GET /api/tickets/tablero?vista=mantenciones`: asignados.
- `GET /api/laboratorios/[id]`: reportante, asignado y autores de comentarios de tickets de equipos.
- `GET /api/mantenciones-programadas`: reportante y participantes asignados.
- `GET /api/mantenciones/[id]` y `GET /api/mantenciones`: autor del registro.
- `GET /api/equipos/[id]/detalle`: asignado, reportante, autores de comentarios y autores de mantenciones asociadas al equipo.

Cada respuesta resuelve ids en lote con una consulta tenant-scoped. Las columnas de historial permanecen sin modificar.
