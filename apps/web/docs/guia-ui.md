# Guía de interfaz — Control de Fallas

## Principios

- Minimalista con jerarquía: títulos claros, agrupación útil y espacio para leer; no convertir cada dato en una tarjeta.
- Densidad cómoda: filas de tabla de al menos 44 px, controles de 40–44 px y párrafos de hasta 80 caracteres por línea.
- Un acento de marca por contexto. Usar `--brand-primary` y sus utilidades existentes; reservar rojo suave para fallas y peligro, ámbar para advertencias y azul suave para selección e información.
- Esquinas redondeadas y bordes finos definen los grupos. Las superficies claras/oscuras contrastan por tono y borde, sin sombras duras ni grandes halos.
- Como máximo una animación destacada por pantalla. Las interacciones corrientes pueden responder con cambios sutiles de color o borde.

## Tokens

- **Tipografía:** mantener la familia del sistema que ya usa la aplicación (`system-ui`, con sus fallbacks nativos). No sumar una fuente externa sin una mejora demostrable. Escala: 12 px para metadatos; 14 px para controles; 16 px para cuerpo; 20 px para títulos de sección; 24–28 px para títulos de página. Usar pesos 400, 500 y 600.
- **Espaciado:** escala base de 4 px: 4, 8, 12, 16, 24, 32 y 40 px. Preferir 16–24 px entre grupos y 8–12 px dentro de ellos.
- **Radios:** 6 px en elementos compactos, 8 px en controles y 12 px en superficies; píldora solo para chips.
- **Bordes:** 1 px con tokens de borde existentes; priorizar `--cf-borde`/`--border` y sus equivalentes oscuros.
- **Superficies:** claro: fondo `--cf-fondo`, contenido `--cf-superficie`; oscuro: `--cf-fondo` y `--cf-superficie` de `.dark`. No fijar colores de marca ni sobrescribir el tema de tenant.
- **Semántica:** éxito verde suave; peligro/falla rojo suave; advertencia ámbar; información/selección azul suave. Acompañar el color con texto o icono accesible.
- **Tickets:** conservar los estados de dominio y sus etiquetas de `lib/estados/presentacion.ts`; no cambiar valores de API. Pendiente ámbar, revisión/selección azul, reparado/aplicado verde, cerrado violeta, cancelado/falla rojo suave y estados neutros en gris.

## Movimiento y carga

- Transiciones de 150–200 ms `ease-out`, solo opacidad y transform cuando aporten una respuesta clara. Sin parallax ni rebotes; respetar `prefers-reduced-motion`.
- El esqueleto debe imitar filas, formulario, tarjetas o gráfico que reemplaza. Evitar ruedas a pantalla completa.
- Mostrar primero el contenido disponible y cargar secciones secundarias progresivamente; ejecutar en paralelo solicitudes independientes.
- Los estados vacíos explican qué falta y ofrecen una acción cuando existe. Los errores dicen qué falló y permiten «Reintentar».

### Cargas por pantalla

| Pantalla | Vista previa durante la carga |
| --- | --- |
| Inicio de sesión y rutas de auth | Marca, título, campos y acción en una tarjeta de formulario. |
| Perfil: cambiar contraseña | Título y formulario de tres campos, con superficie de tarjeta. |
| Estadísticas | Cuatro indicadores y paneles de gráfica con ejes/barras. |
| Buscador e historial de equipos | Filtros y filas de tabla; se conserva la vista de tabla en su ruta de carga. |
| Admin: usuarios, equipos, credenciales, auditoría y bajas | Cabecera, controles de búsqueda/acción y filas de tabla. |
| Admin: laboratorios y tipos/categorías | Controles y tarjetas/listado de resultados. |
| Admin: catálogo de equipos y códigos QR | Lista de selección y tarjetas de equipo. |
| Admin: distribución de laboratorio o piso | Barra de acciones y plano en forma de celdas. |
| Plataforma: instituciones | Indicadores, filtros y tabla; las pestañas de cada institución cargan formularios, resumen o tablas según su contenido. |
| Plantillas de correo e informes | Campos del editor y panel de vista previa. |

Los indicadores de espera giratorios se reservan para botones de acción y operaciones pequeñas. El contenido grande usa un esqueleto con la forma final.

## Accesibilidad y consistencia

- Contraste WCAG AA, foco visible con teclado, etiquetas asociadas a controles y objetivos táctiles de al menos 44 × 44 px cuando el espacio lo permita.
- En 2–3 opciones, preferir el control segmentado ya existente a radios pequeños o un select.

## Antipatrones que evitamos

- Gradientes decorativos de relleno; iconos en círculos de color repetidos sin significado.
- Tarjetas idénticas apiladas con una línea de color a la izquierda; centrar toda la página por defecto.
- Emojis como marcadores; sombras difusas grandes; copys genéricos como «¡Todo listo!» sin orientar al usuario.
- Etiquetas en mayúsculas espaciadas para adornar, una tipografía monoespaciada para metadatos sin necesidad y entradas animadas de listas.
