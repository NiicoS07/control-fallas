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
| `app/admin/pisos/page.tsx` | Número de piso en fila | `/admin/pisos/<id>/layout` | Enlace real | El enlace comparte fila con acciones independientes. |
| `app/admin/equipos/baja/page.tsx` | QR del equipo dado de baja | `/equipos/detalle/<id>` | Enlace real | Clic normal conserva el modal; modificadores abren página. |
| `app/admin/credenciales/page.tsx` | Nombre de laboratorio | `/laboratorios/<id>` | Enlace real | La credencial en sí no cuenta con una página de edición; crear/restablecer/activar siguen siendo acciones modales. |
| `app/inicio/components/MapaPisos.tsx` | Acciones vacías de layout/asignación y “crear piso” | `/admin/pisos/<id>/layout`, `/admin/laboratorios`, `/admin/pisos` | Enlace real | Se sustituyeron botones de navegación por enlaces. |
| `app/inicio/components/MapaPisos.tsx` | Celda de laboratorio | `/laboratorios/<id>` | Enlace real con modal | Clic izquierdo normal conserva la selección/modal; Ctrl/Cmd/Shift/Alt y ruedita quedan nativos. |
| `app/laboratorios/[id]/page.tsx` | Celdas de equipo del plano | `/equipos/detalle/<id>` o `/admin/equipos/detalle/<id>` | Enlace real con ficha en panel | Clic normal conserva el panel; rueda/modificadores/contextual abren la ruta de detalle del rol. Enter navega al detalle y Tab recorre celdas. |
| `app/laboratorios/vista/page.tsx` | Celdas de equipo | `/equipos/detalle/<id>` o `/admin/equipos/detalle/<id>` | Enlace real | Clic normal conserva la llegada al laboratorio y la marca; rueda/modificadores abren el detalle de equipo. El botón de información sigue abriendo la ficha en panel. |
| `components/laboratorios/MiniPlano.tsx` | Celdas en modo lectura con `hrefEquipo` | Destino provisto por cada vista, normalmente `/equipos/detalle/<id>` | Enlace real opcional | Clic normal ejecuta el callback existente cuando la vista lo define; navegación modificada conserva el destino HTML. Teclado conserva foco y navegación nativa. |
| `components/laboratorios/UbicacionEquipo.tsx`, `app/mantenciones/[id]/page.tsx`, `components/tickets/TicketPlanoAfectados.tsx`, `MantencionProgramadaPlano.tsx`, `admin/minimapa-demo/page.tsx` | Celdas de equipo de MiniPlano | Detalle de equipo según rol | Enlace real vía `hrefEquipo` | En la ubicación de equipo, clic normal sigue abriendo el laboratorio; en planos de tickets/mantenciones, sigue enfocando la fila. |
| `app/mantenciones/nueva/page.tsx`, `app/mantenciones/programadas/nueva/page.tsx`, `admin/minimapa-demo/page.tsx` | Planos usados para elegir equipos (`uno`, `varios`, `marcar` o sala completa con `incluirTodos`) | — | Excepción por selección | Se mantienen botones de selección, no enlaces de navegación; no se añade `hrefEquipo` en estos modos. |
| `app/admin/laboratorios/[id]/equipos/page.tsx` | Celdas de equipos del editor de layout | `/admin/equipos/detalle/<id>` | Enlace real con modal | Clic normal conserva el modal y las acciones de arrastre; rueda/modificadores abren el detalle. |
| `app/inicio/components/ListaFallas.tsx` | Fila/tarjeta de ticket | `/tickets/<id>` | Enlace real con modal | Clic normal conserva modal; modificadores y ruedita abren el detalle. |
| `app/inicio/components/ListaFallas.tsx` | Selector Fallas / Solicitudes / Mantenciones | Filtro de la lista actual | Botones/selector | Excluido: cambia categoría en pantalla, no navega a otra página; no se tocó `SwitchSegmentado`. |
| `app/tablero/TarjetaTicket.tsx` | Tarjeta de ticket | `/tickets/<id>` | Enlace real con modal | Clic normal abre el modal; navegación modificada sigue el `href`. El selector de prioridad permanece encima como control separado. |
| `app/tablero/TarjetaMantencionCard.tsx` | Tarjeta de mantención programada | `/mantenciones/programadas/<id>` | Enlace real con modal | Clic normal abre el modal; navegación modificada sigue el `href`. |
| `app/tablero/TableroReportes.tsx`, `TableroMantenciones.tsx`, `TableroPageContent.tsx` | Selectores/filtros/vista | Query de `/tablero` | Navegación imperativa | Excluidos: actualizan filtros o vista de la misma página, no representan un destino de fila/tarjeta. |
| `components/tickets/TicketPlanoAfectados.tsx` | Celda de equipo dentro de `MiniPlano` | `/equipos/detalle/<id>` | Enlace real con foco normal | Clic normal conserva el foco en la fila de equipo; rueda, modificadores y menú contextual abren el detalle. Las filas de equipos y “Ver en el laboratorio” también son enlaces reales. |
| `components/tickets/MantencionProgramadaPlano.tsx`, `MantencionProgramadaDetalle.tsx` | Celda y fila de equipo | Detalle de equipo según rol | Enlace real con foco normal | Clic normal desplaza la lista hasta la fila; rueda, modificadores y menú contextual abren el detalle del equipo. El acceso “Ver en el laboratorio” conserva `Link` real. |
| `app/admin/laboratorios/[id]/equipos/page.tsx` | Accesos a layout/laboratorio/gestión/historial/QR | Rutas admin/laboratorio/equipo | Enlace real | El `router.push` que redirige al layout si faltan datos queda excluido como navegación programática de recuperación/carga. |
| `app/admin/laboratorios/[id]/layout/page.tsx` | Atajos a equipos/gestión | Rutas admin | Enlace real | Convertidos a `Link`. |
| `app/admin/pisos/[id]/layout/page.tsx` | Volver a pisos/laboratorios | `/admin/pisos`, `/admin/laboratorios` | Enlace real con confirmación | Clic normal conserva la confirmación de cambios sin guardar; los modificadores abren la ruta indicada. |
| `app/admin/usuarios/page.tsx` | Fila de usuario | Modal de detalles | Modal | Se conserva: no hay ruta de detalle/edición de usuario verificada. Crear/editar/eliminar son acciones separadas. |
| `app/admin/equipos/catalogo/page.tsx`, `app/admin/categorias-mantencion/page.tsx` | Crear/editar catálogo | — | Modal | Excepción: no existe una página destino de edición; controles ejecutan creación/edición en línea modal. |
| `app/admin/auditoria/page.tsx` | Fila de auditoría | — | No navega | La fila solo presenta datos; no hay página de detalle identificada. |
| `app/mantenciones/[id]/page.tsx` | Volver tras guardar/cancelar | `/mantenciones` | `router.push` | Excluido: navegación posterior a mutación/acción de flujo. |
| `app/mantenciones/programadas/nueva/page.tsx` | Tras crear programación | `/mantenciones/programadas/<id>` | `router.push` | Excluido: navegación posterior al envío del formulario. |
| `app/auth/login/page.tsx`, `forgot-password/page.tsx`, `reset-password/page.tsx` | Enlaces entre login/restablecimiento | `/auth/forgot-password`, `/auth/login` | Enlace real | Los botones de navegación se convirtieron; el envío de credenciales/restablecimiento conserva su flujo. |
| `app/auth/login/page.tsx`, `activate/page.tsx`, `reset-password/page.tsx`, `mantenciones/[id]/page.tsx`, `mantenciones/programadas/nueva/page.tsx` | Redirecciones después de autenticación/activación/guardado | Destino según resultado | Navegación programática | Excluidas: redirecciones posteriores a mutación o envío de formulario. |
| `hooks/useSessionValidation.ts` | Guardas de sesión | Login/institución suspendida | `router.push` | Excluido: navegación programática del guard. |
| `app/platform/_lib/ActivityBrowser.tsx` | Fila de actividad | Modal de entrada | Modal | Se conserva la inspección actual; el parámetro abre el modal dentro de la misma pantalla, sin una página de detalle asociada. |
| `app/platform/page.tsx`, `app/tablero/TableroReportes.tsx`, `TableroMantenciones.tsx`, `_lib/ActivityBrowser.tsx` | Filtros/paginación/consulta | Query de la vista actual | `router.replace`/`push` | Excluidos: actualizan el estado de la vista actual. |
| `components/reportTemplates/ReportTemplateEditor.tsx` | Abrir exportación | URL de descarga | `window.open` | Excluido: abre un archivo/preview, no navegación a página interna. |

## Alcance

Los resultados interactivos de tickets y tarjetas priorizadas conservan el modal con clic normal y ahora exponen un destino HTML real para abrir en otra pestaña. `esClicNormal` en `src/lib/esClicNormal.ts` cubre clic izquierdo sin modificadores y evita interceptar Ctrl/Cmd/Shift/Alt, botones secundarios/ruedita y eventos ya cancelados. `MiniPlano` acepta `hrefEquipo` opcional para ofrecer enlaces reales por celda sin cambiar los modos actuales cuando no se proporciona. No se tocaron `SwitchSegmentado.tsx`, `switch-segmentado.ts`, `mantenciones/nueva` ni `mantenciones/programadas/nueva`.
