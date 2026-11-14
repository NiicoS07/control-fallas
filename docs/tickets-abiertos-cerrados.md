# Tickets abiertos y cerrados

Un ticket de falla, solicitud o mantención sigue abierto hasta **CERRADO** o
**CANCELADO**. **REPARADO** significa «Reparado» para fallas y «Completado» para
solicitudes: permanece visible, cuenta en el badge de abiertos y conserva su
asignación. El estado técnico del equipo es independiente del cierre del ticket.

La regla vive en `apps/web/src/lib/tickets/estados.ts`,
`apps/desktop/src/renderer/lib/statusPresentation.ts` y
`apps/mobile_flutter/lib/tickets/estados.dart`. Los módulos de presentación web y
Flutter reexportan la regla para mantener compatibles sus consumidores.

## Inventario de decisiones

- Web, listas: `inicio/components/ListaFallas`, `hooks/useMiDia`,
  `lib/inicio/mi-dia`, `laboratorios/[id]` («Tickets Reportados»), `historial`,
  `lib/mantenciones/programadas-lista` y `mantenciones/programadas`.
- Web, tablero: `lib/tablero/columnas`, `ColumnaTablero`, `TarjetaTicket` y
  `api/tickets/tablero`. Reparado conserva su columna abierta, ordenada por
  prioridad; solo Cerrado/Cancelado usan el orden y recorte de terminales.
  Las mantenciones programadas usan `columnas-mantenciones` (completas equivale a
  Cerrado, canceladas a Cancelado; las demás se agrupan por asignación).
- Web, badges/contadores e historial de equipos: `admin/laboratorios/[id]/equipos`,
  `api/equipos-todos`, `api/equipos-historial` y `api/equipos/[id]/detalle`.
- Web, guardas y consultas de trabajo activo: `auth/authorize`,
  `tickets/solicitud-ejecucion`, `api/mantencion-programada`,
  `api/tickets`, `api/tickets/[id]`, sus rutas `comentarios`, `editar`,
  `prioridad`, `close`, y `api/tickets/items/[id]/{falla,resultado}`;
  componentes `CambiarPrioridad`, `SolicitudCerrar`, `MantencionProgramadaDetalle`,
  `TicketDetalleContenido` y conversión de solicitudes a mantención.
  La baja de equipos (`api/equipos_api/[id]`, `validaciones-equipo`) consulta el
  estado del ticket padre: reparar un item no cierra su ticket.
- Desktop: `MainScreen` usa la partición común tanto para listas por tipo como
  para sus badges y «Cerrados». `TicketDetailModal` y `ticketActionErrors` usan
  la misma guarda. `LabMapView` solo representa estados técnicos de equipos.
- Flutter: `Ticket.abierta`, `TicketListPredicates`, `TicketsProvider`,
  `tickets_list_tab`, `home_screen` (badges), `lab_map_screen`, `map_tab`,
  `mantenciones_programadas_screen`, `mantencion_detail_screen`,
  `ticket_chat_screen`, `solicitud_ejecucion`, `solicitud_cerrar` y
  `escaneo_equipo` consumen la regla común directamente o vía el modelo.

## Mi día y estados técnicos

«Mis tickets» incluye Reparado/Completado mientras siga asignado al usuario.
«Para tomar» mantiene la selección de tickets sin asignar, de prioridad Alta o
Media y en Pendiente/En revisión; Reparado no admite asignación en la API.
Las mantenciones ya cerradas o canceladas tampoco permanecen en Mi día aunque
conserven participantes. Las estadísticas por estado y sus métricas de resolución
no cambian: resolver y cerrar son hechos distintos.

La reparación avanza mediante las acciones del item, sin saltarse el código QR
(o su ingreso manual) ni la propiedad del ticket: item Pendiente corresponde a
equipo Falla reportada; iniciar reparación deja item En revisión y equipo En
reparación; marcar reparado deja equipo Reparado; cerrar el ticket lo normaliza
a OK. Las solicitudes usan resultados por equipo, sin modificar su estado técnico.

La caché móvil compara también los items y estados técnicos, porque estos pueden
cambiar sin cambiar la versión del ticket padre. El laboratorio se suscribe a los
eventos de su espacio, recarga equipos y tickets y se refresca al volver del
detalle. El mapa muestra el estado técnico vivo; cuenta los tickets abiertos por
separado, de modo que un ticket reparado abierto no vuelve rojo al equipo.
