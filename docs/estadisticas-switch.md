# Estadísticas por vista

`/estadisticas` reúne Fallas, Solicitudes y Mantenciones. `?vista=fallas` o la
URL sin parámetro muestran Fallas; `?vista=solicitudes` muestra Solicitudes;
`?vista=mantenciones` muestra el panel de Mantenciones y solo está disponible
para Admin y Soporte Técnico. La vista se conserva en la URL.

El dashboard recibe `?tipo=FALLA` o `?tipo=SOLICITUD`. FALLA incluye reportes
FALLA y registros MANTENCION históricos no programados, pero excluye los
programados. SOLICITUD incluye solo solicitudes. La exportación de tickets
acepta el mismo parámetro. Si se omite, se mantiene el comportamiento general
anterior para compatibilidad.

Por el filtro real, los totales que antes mezclaban solicitudes y fallas
bajarán en la vista Fallas. Este cambio corrige el conteo; no implica pérdida
de tickets. Solicitudes no ofrece prioridad y presenta REPARADO como
«Completado».
