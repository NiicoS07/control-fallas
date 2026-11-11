# MiniPlano

`MiniPlano` (`src/components/laboratorios/MiniPlano.tsx`) renderiza el `layoutJson` persistido como cuadrícula accesible. No escribe cambios ni requiere endpoint: recibe datos ya hidratados del laboratorio.

```tsx
<MiniPlano laboratorio={laboratorio} modo="ver" equiposResaltados={[12, 15]} compacto />
<MiniPlano laboratorio={laboratorio} modo="uno" seleccion={seleccion} onSeleccionar={setSeleccion} />
<MiniPlano laboratorio={laboratorio} modo="varios" seleccion={seleccion} onSeleccionar={setSeleccion} />
<MiniPlano laboratorio={laboratorio} modo="marcar" equipoMarcado={12} />
<MiniPlano laboratorio={laboratorio} modo="marcar" equipoMarcado={12} tamano="mini" />
```

`laboratorio` acepta `id`, `nombre`, `layoutJson` y opcionalmente `equipos` para informar los no ubicados. `ver` resalta `equiposResaltados`; `marcar` pulsa `equipoMarcado` hasta que el puntero entra sobre esa celda o se enfoca/toca, sin timeout; `uno` devuelve arreglo de cero o un ID; `varios` alterna IDs y ofrece «Todo el laboratorio» e «Invertir». `tamano="mini"` usa celdas de 28 px (23 px con el alias legado `compacto`), y `tamano="medio"` es el valor predeterminado, con celdas de 38–44 px y ancho máximo aproximado de 520 px. `etiquetaAccesible` reemplaza el nombre accesible del plano.

La marca usa contorno y pulso, con alternativa estática cuando `prefers-reduced-motion` está activo. `marcaEstatica` fija el contorno sin animación (para la ubicación en el detalle); `enlacePlano` vuelve el plano completo un único enlace accesible y muestra las celdas como vista previa no interactiva. Las celdas muestran un icono compacto y, en tamaño medio, el sufijo corto del código; el tooltip y la etiqueta accesible conservan nombre/código completo. Fila y posición son base 1: índice vertical + 1 e índice horizontal + 1 (incluidos pasillos/slots vacíos, como la cuadrícula del editor). El helper está en `src/lib/miniplano.ts`.

Demo de QA interna: `/admin/minimapa-demo`, restringida al rol ADMIN. El GET de laboratorios hidrata equipos en `slot.equipo`; los slots legacy pueden conservar solo `equipoId`, por lo que se recomienda pasar también `equipos` para detectar los no ubicados.

La demo mantiene los equipos afectados de `ver` aparte de la selección de `uno`/`varios`; la selección se resume con los códigos/nombres y puede limpiarse. El equipo a marcar se elige entre los equipos ubicados y el pulso termina al interactuar con esa celda. «Volver a marcar» lo rearma. El selector «Tamaño» permite probar `mini` y `medio`.

En el detalle del ticket, «Ver en el laboratorio» agrega `?equipo=` cuando hay un solo afectado, para enfocar ese PC; con varios equipos abre el laboratorio sin elegir uno, manteniendo el plano completo y solo el conjunto del ticket resaltado. El nombre del laboratorio se pide a la API de laboratorio, en vez de reutilizar el campo textual heredado `ticket.ubicacion` (que podía representar un aula); la web no muestra aulas.
