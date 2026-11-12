# MiniPlano

`MiniPlano` (`src/components/laboratorios/MiniPlano.tsx`) renderiza `layoutJson` como cuadrícula accesible. Recibe datos ya hidratados del laboratorio.

```tsx
<MiniPlano laboratorio={laboratorio} modo="ver" equiposResaltados={[12, 15]} tamano="medio" />
<MiniPlano laboratorio={laboratorio} modo="uno" seleccion={seleccion} onSeleccionar={setSeleccion} />
<MiniPlano laboratorio={laboratorio} modo="varios" seleccion={seleccion} onSeleccionar={setSeleccion} />
<MiniPlano laboratorio={laboratorio} modo="marcar" equipoMarcado={12} />
```

`laboratorio` acepta `id`, `nombre`, `layoutJson` y opcionalmente `equipos` para informar los no ubicados. `ver` resalta `equiposResaltados`; `marcar` pulsa hasta que se interactúa con la celda, sin límite de tiempo; `uno` devuelve cero o un ID; `varios` alterna selección y ofrece «Todo el laboratorio» e «Invertir». `incluirTodos` rellena todos los equipos para vistas de solo lectura. `tamano="mini"` usa celdas objetivo de 28 px (23 px con el alias legado `compacto`); `medio` es el valor predeterminado con celdas objetivo de 38–44 px y ancho máximo aproximado de 520 px. Se reduce al ancho disponible sin scroll horizontal.

## Tokens de estado

- `tonoResaltado="peligro"` (predeterminado en `ver`): rojo institucional con relleno para equipos afectados.
- `tonoResaltado="primario"`: acento azul con relleno para selección del usuario o equipo consultado.
- Ámbar se reserva para advertencias.

El color se acompaña de icono, estado accesible y etiqueta completa. `marcaEstatica` quita el pulso, para el detalle de equipo; `enlacePlano` vuelve la vista previa un único enlace accesible. Cada celda muestra solo el icono; tooltip y `aria-label` conservan nombre y código. Fila y posición son base 1: índice vertical/horizontal + 1, incluidos pasillos y huecos, igual que el editor. Los helpers puros viven en `src/lib/miniplano.ts`.

La demo interna está en `/admin/minimapa-demo` (rol ADMIN). `SwitchSegmentado` (`src/components/ui/SwitchSegmentado.tsx`) es un radiogroup deslizante accesible por teclado y respeta `prefers-reduced-motion`.

En tickets, «Ver en el laboratorio» enlaza con `?equipos=1,2,3` para marcar cada afectado. La página de laboratorio también acepta el legado `?equipo=1`. Consume esos parámetros una sola vez, conserva el resto de query y el hash y limpia la URL sin recarga ni entrada de historial. Las marcas se mantienen en memoria mientras esa vista siga abierta, incluso tras limpiar; una recarga no las restaura. «Mostrar marcas» las restaura durante esa vista. Pasar/focalizar/tocar un marcado limpia su tira contigua de fila; pasillos, huecos y equipos sin marcar dividen tiras. Si todo el laboratorio está marcado, una interacción limpia el grupo completo. Escape y «Quitar marcas» limpian todo. Hasta seis marcas pulsan continuamente; con más de seis, el pulso dura cuatro segundos y luego queda el relleno. Movimiento reducido desactiva el pulso.

El detalle del ticket obtiene nombre/número del laboratorio desde su API, no de `ticket.ubicacion` heredado que podía ser un aula; la web no muestra aulas.
