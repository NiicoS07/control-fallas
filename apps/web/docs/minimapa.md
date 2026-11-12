# MiniPlano

`MiniPlano` (`src/components/laboratorios/MiniPlano.tsx`) renderiza `layoutJson` como una cuadrícula accesible a partir de datos ya hidratados del laboratorio.

```tsx
<MiniPlano laboratorio={laboratorio} modo="ver" equiposResaltados={[12, 15]} tamano="grande" tonoResaltado="peligro" />
<MiniPlano laboratorio={laboratorio} modo="uno" seleccion={seleccion} onSeleccionar={setSeleccion} />
<MiniPlano laboratorio={laboratorio} modo="varios" seleccion={seleccion} onSeleccionar={setSeleccion} />
<MiniPlano laboratorio={laboratorio} modo="marcar" equipoMarcado={12} tonoResaltado="primario" />
```

`laboratorio` acepta `id`, `nombre`, `layoutJson` y opcionalmente `equipos` para informar los equipos no ubicados. `ver` resalta `equiposResaltados`; `marcar` pulsa hasta que se interactúa con la celda; `uno` devuelve cero o un ID; `varios` alterna equipos y ofrece «Todo el laboratorio» e «Invertir». `incluirTodos` rellena todos los equipos en modo de solo lectura.

## Tamaños y leyenda

- `mini`: celdas objetivo de 30 px (25 px con el alias legado `compacto`); no dibuja leyenda, cada casilla tiene tooltip.
- `medio`: celdas objetivo de 48–54 px, ancho máximo aproximado de 620 px; tamaño predeterminado.
- `grande`: celdas objetivo de 60–68 px, ancho máximo aproximado de 820 px; se usa en la tarjeta de ubicación del detalle del ticket.

Los tamaños `medio` y `grande` se reducen al ancho disponible, sin scroll horizontal. La leyenda desplegable explica equipos, puestos especiales, pasillo, vacío y los tonos de información y falla. PROYECTOR se muestra con icono morado y borde punteado; DOCENTE/ESTUDIANTE, BLOQUEADO, PASILLO y VACIO tienen tratamientos e iconos discretos. Las casillas vacías no son seleccionables.

## Colores y celdas

Las casillas siguen el lenguaje del plano de laboratorio: fondo blanco, borde gris fino y esquinas redondeadas; equipos activos con estado OK conservan el tinte verde muy suave de la vista completa. Equipo sin estado usa icono gris.

- Selección del usuario e intención informativa (detalle de equipo, SOLICITUD y MANTENCIÓN): azul suave (`blue-50`/borde `blue-300`/icono `blue-700`; oscuro con azul translúcido).
- Falla: rojo suave (`red-50`/borde `red-300`/icono `red-700`; oscuro con rojo translúcido). Solo se asigna a equipos afectados por tickets de tipo `FALLA`.
- Ámbar se reserva para advertencias.

El color se acompaña del icono, estado accesible y etiqueta completa. Las marcas usan pulso de contorno sutil; `marcaEstatica` lo desactiva (detalle del equipo). `prefers-reduced-motion` desactiva animaciones. Tooltip y `aria-label` conservan el nombre/código completo; las celdas solo muestran icono. Fila y posición son base 1: índice vertical/horizontal + 1, incluidos pasillos y huecos. Los helpers están en `src/lib/miniplano.ts`.

## Llegada al laboratorio

Los enlaces informativos usan `?equipo=ID&marca=info`; tickets enlazan `?equipos=1,2,3&marca=falla` solo para tipo `FALLA`; SOLICITUD y MANTENCIÓN usan `marca=info`. Ausencia o valor inválido de `marca` se interpreta como `info`. La página consume `equipo(s)` y `marca` una vez, limpia esos parámetros sin perder filtros/hash y sin añadir historial. Las marcas quedan en memoria mientras esa vista siga abierta: recargar ya no las restaura. «Mostrar marcas» las restaura dentro de esa vista. Pasar/focalizar/tocar un equipo marcado limpia su tira contigua de fila; pasillos, huecos y equipos sin marcar dividen tiras. Si todo el laboratorio está marcado, una interacción limpia el grupo entero. Escape y «Quitar marcas» limpian todo. Hasta seis marcas pulsan continuamente; con más de seis, el pulso dura cuatro segundos. Movimiento reducido desactiva el pulso.

## Controles y pantallas

`SwitchSegmentado` (`src/components/ui/SwitchSegmentado.tsx`) es un radiogroup con flechas de teclado, foco visible y transición reducida. Su pastilla activa toma `--brand-primary`; el texto se elige entre blanco/negro según contraste WCAG, con razón mínima AA (4.5:1). Deshabilitado, la pastilla mezcla al 50% ese primario con la superficie clara/oscura del control y vuelve a elegir texto con contraste AA; se mantiene legible y no atenúa el texto por opacidad. La selección cambia con el branding institucional.

La demo interna está en `/admin/minimapa-demo` (rol ADMIN) y permite probar los tres tamaños. El detalle del ticket muestra una tarjeta propia «Ubicación y equipos afectados» debajo de «Detalles del Ticket»; el nombre y número del laboratorio provienen de su API, no de `ticket.ubicacion` heredado que podía representar un aula. La tarjeta usa el tamaño grande y se ajusta al ancho del modal del inicio.
