# Plantillas de QR

El POST `/api/equipos_api/generar-qr-pdf` acepta `equipoIds` (1–500), `orden` (`ubicacion`, `codigo` o `tipo`), `agrupar` (boolean), `tamano` (`grande`, `mediana` o `pequena`) y `logo` (boolean). Los valores por omisión son ubicación, agrupado y mediana; `logo` se omite por defecto. Con agrupación activa, `orden` controla el orden dentro de cada grupo y `ubicacion` usa fila y puesto; sin agrupación, código y tipo producen una lista continua ordenada por el campo elegido. Los campos desconocidos o valores no permitidos se rechazan con 400.

Las etiquetas son A4: grande ocupa 2×3, mediana 3×4 y pequeña 4×5. Cada laboratorio comienza en hoja nueva y se ordena por fila y puesto; equipos sin slot siguen por código. Las aulas son grupos independientes y «Sin ubicación» cierra el documento. Sin agrupación se imprime una lista continua. Los grupos se paginan automáticamente.

Para agregar un tamaño, incorporar su rejilla en `GEOMETRIAS` de `src/lib/equipos/qr-hoja.ts`, ajustar el espacio de QR en `calcularGeometria` y validar el valor nuevo en `validarOpcionesQr`.
