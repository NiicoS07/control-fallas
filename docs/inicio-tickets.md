# Estado actual de tickets en Inicio

Inspección previa a los cambios de Ola 4.

- `inicio/page.tsx` presenta un mapa de laboratorios y una única lista lateral titulada “Fallas recientes”; en móvil la misma lista se abre desde un botón flotante y un drawer.
- `ListaFallas.tsx` consulta `/api/tickets/recientes`, aplicando filtros globales de tipo y prioridad en la petición. Por eso fallas, solicitudes y mantenciones aparecen en el mismo flujo y comparten paginación de 10 elementos.
- Los ítems usan el tipo/prioridad como clasificación secundaria; distinguen agrupaciones de equipos de reportes individuales. El clic o Enter abre `TicketDetalleModal`.
- Estados terminales (CERRADO, CANCELADO y visualmente el resto de las terminaciones) se muestran apagados. La API devuelve todo el resultado filtrado; la paginación opera sobre ese arreglo en cliente.
- Los grupos cerrados no están plegados por tipo en el componente actual. `MapaPisos.tsx` muestra los pisos como planos y no tiene un selector de laboratorio/piso; no se requiere cambiar su interacción para esta solicitud.
- El selector actual del tablero es un tablist de dos vistas con navegación por flechas/Home/End y activación automática. Los filtros de tipo, prioridad y sala son selects; el de sala puede tener muchas opciones.
