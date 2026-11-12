# Repaso de enlaces reales

Inventario de navegación por interacción de usuario en `apps/web/src`. Se excluyen redirecciones posteriores a login, mutaciones y envíos de formularios, y cambios de consulta/paginación que conservan la vista actual.

| Archivo | Elemento | Destino | Estado actual | Acción / excepción |
|---|---|---|---|---|
| `app/admin/equipos/page.tsx` | Código QR en fila | `/equipos/detalle/<id>` | Enlace real | Enlace estirado sobre la fila; acciones quedan encima. |
| `app/admin/buscador-equipos/page.tsx` | Nombre/tipo de equipo | `/equipos/detalle/<id>` | Enlace real | Link accesible en celda principal. |
| `app/admin/historial-equipos/page.tsx` | Nombre/tipo de equipo | `/equipos/detalle/<id>` | Enlace real | Link accesible en celda principal. |
| `app/admin/laboratorios/gestion/page.tsx` | Nombre de laboratorio | `/laboratorios/<id>` | Enlace real | Link en celda principal; editar sigue siendo acción. |
| `app/platform/page.tsx` | Fila de institución | `/platform/instituciones/<id>` | Enlace real | Enlace estirado con etiqueta accesible. |
| `app/platform/instituciones/[id]/page.tsx`, `transiciones/page.tsx` | Volver al dashboard | `/platform` | Enlace real | Botones convertidos a enlaces. |
| `app/admin/laboratorios/[id]/equipos/page.tsx` | Editar layout, ver laboratorio, volver | Rutas de laboratorio/admin | Enlace real | Botones de navegación convertidos a `Link`; acciones de selección siguen siendo botones. |
| `app/admin/laboratorios/page.tsx` | Botón “Crear piso de laboratorios” | `/admin/pisos` | Enlace real | Se sustituyó la navegación imperativa. |
| `app/inicio/components/MapaPisos.tsx` | Acciones vacías de layout/asignación | `/admin/pisos/<id>/layout`, `/admin/laboratorios` | Enlace real | Se sustituyeron botones de navegación por enlaces. |
| `app/admin/usuarios/page.tsx` | Fila de usuario | Modal de detalles | Modal | Se conserva: no hay ruta de detalle/edición de usuario equivalente verificada. |
| `app/platform/_lib/ActivityBrowser.tsx` | Fila de actividad | Modal por `entry` | Modal | Se conserva el modal de inspección; no se encontró página de detalle independiente. |
| `app/tablero/TarjetaTicket.tsx`, `TarjetaMantencionCard.tsx` | Tarjetas | Ticket/mantención | Intercepción de clic para modal | Pendiente; ruta/modal requiere preservar la interacción, en área de tablero con cambios concurrentes. |
| `app/tablero/TableroReportes.tsx`, `TableroMantenciones.tsx`, `TableroPageContent.tsx` | Selectores/filtros | Query de `/tablero` | Navegación imperativa | Excluidos: cambian filtros/vista en la misma página. |
| `app/inicio/components/ListaFallas.tsx` | Fila de ticket | Ticket/modal | Intercepción de clic | Pendiente de integrar tras la rama del inicio; se evita alterar su layout compartido. |
| `app/inicio/components/MapaPisos.tsx` | Celdas del mapa | Equipo/laboratorio | Selección/modal | Pendiente: requiere conversión coordinada con selección y destino de cada celda. |
| `components/tickets/TicketPlanoAfectados.tsx` | Equipo seleccionado | `/equipos/detalle/<id>` | `router.push` | Pendiente: el clic actual es parte de selección del plano; requiere patrón enlace más selección. |
| `app/admin/laboratorios/[id]/equipos/page.tsx` | Navegación entre equipos/layout/lab | Rutas admin/laboratorio | Botones con `router.push` | Pendiente de revisión por el flujo de edición del layout y los modales de selección. |
| `app/admin/laboratorios/[id]/layout/page.tsx` | Atajos a equipos/gestión | Rutas admin | Botones con `router.push` | Pendiente de conversión. |
| `app/admin/credenciales/page.tsx` | Laboratorio/credencial | — | Texto y acciones modales | No se halló una ruta de detalle/edición de credencial; acciones son mutaciones/modal. |
| `app/admin/pisos/page.tsx`, `app/admin/auditoria/page.tsx` | Filas | Layout/detalle/modal | Navegación modal o imperativa | Pendiente de verificar destinos y acciones internas. |
| `app/mantenciones/[id]/page.tsx` | Volver tras guardar/cancelar | `/mantenciones` | `router.push` | Excluido: navegación posterior a mutación/acción de flujo. |
| `app/mantenciones/programadas/nueva/page.tsx` | Tras crear programación | `/mantenciones/programadas/<id>` | `router.push` | Excluido: navegación posterior al envío del formulario. |
| `app/auth/*`, `hooks/useSessionValidation.ts` | Login, activación, sesión | Auth/inicio | `router.push` / `window.location` | Excluido: redirecciones de autenticación y guardas. |
| `components/reportTemplates/ReportTemplateEditor.tsx` | Abrir exportación | URL de descarga | `window.open` | Excluido: abre un archivo/preview, no navegación a página interna. |

## Alcance

Este pase priorizó enlaces de equipo, laboratorio e institución y las dos navegaciones explícitas de `MapaPisos.tsx`. El inventario muestra los puntos con navegación imperativa restantes y los casos cuyo comportamiento actual es modal o selección; requieren pasos específicos antes de convertirlos para evitar cambios de flujo o conflictos con las ramas concurrentes.
