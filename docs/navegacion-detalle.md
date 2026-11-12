# Inventario de navegación al detalle

Auditoría de la rama `feat/navegacion-detalle` (ola 3). Las rutas de detalle de equipo canónicas son `/equipos/detalle/[id]`; las rutas admin de equipo son otra presentación del mismo dominio.

| Pantalla | Lista / elemento | Estado previo | Destino / resultado |
|---|---|---|---|
| `/mantenciones` | Registros de trabajo realizado | Cada fila tenía acciones separadas, sin navegación a detalle | **Nuevo:** fila completa enlaza a `/mantenciones/[id]`; se conservan editar, borrar, ver equipo y ticket |
| `/mantenciones/[id]` | Registro de mantención | **No existía** | **Nuevo:** detalle con laboratorio/equipo, clase, categoría, descripción, autor y fecha; MiniPlano cuando hay equipo |
| `/mantenciones/programadas` | Mantenciones planificadas | OK; cada tarjeta ya era `Link` | `/mantenciones/programadas/[id]` |
| `/tablero` | Tickets y mantenciones programadas | OK; tarjetas abren modal con «Abrir página completa» | `/tickets/[id]` y `/mantenciones/programadas/[id]` |
| `/historial` | Tickets | Fila usaba `onClick` en `tr`, no enlace nativo | **Nuevo:** tarjeta completa es enlace nativo a `/tickets/[id]` |
| `/inicio` | Tickets recientes / lista de fallas | Abre el detalle lateral; los tickets tienen entrada al detalle | `/tickets/[id]` desde el detalle |
| `/buscador-equipos` y `/admin/buscador-equipos` | Equipos | El detalle ya se alcanzaba desde enlace separado | `/equipos/detalle/[id]` |
| `/historial-equipos` | Equipos con eventos | OK; incluye enlace de detalle | `/equipos/detalle/[id]` |
| `/laboratorios/vista` | Equipos en el plano | Panel lateral con enlace «Ver detalle del equipo» | `/admin/equipos/detalle/[id]` |
| `/laboratorios/[id]` | Equipos en el plano | Panel lateral con enlace «Ver detalle del equipo» | `/admin/equipos/detalle/[id]` |
| `/admin/equipos` | Tabla de equipos | Edición y baja siguen como botones; equipo enlazado desde el código | `/equipos/detalle/[id]` |
| `/estadisticas` | Métricas y gráficos | Resumen no enlaza a listado filtrado | Números agregados; no se consideró seguro inventar filtros no soportados |
| Resultados de búsqueda | Búsqueda de equipos | Resultados van al detalle desde acción existente | `/equipos/detalle/[id]` |
| `/equipos/por-ubicar` | Equipos sin laboratorio o fuera del plano | **Nuevo** | Fila completa a `/equipos/detalle/[id]`; acciones a gestión o editor de plano |

## Resolución de ubicación

- Sin laboratorio: `Asignar laboratorio` abre `/admin/equipos` (edición de equipo).
- Con laboratorio sin celda en el layout: `Ubicar en el plano` abre `/admin/laboratorios/[id]/layout`.
- El endpoint `/api/equipos/por-ubicar` exige ADMIN o SOPORTE_TECNICO y limita equipos y laboratorios al tenant autenticado. Recupera equipos y layouts en consultas por lote y excluye `DADO_BAJA`.
- El retiro de equipos irreparables y los cambios de estado quedan fuera de esta ola.
