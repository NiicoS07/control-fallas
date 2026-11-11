# MiniPlano

`MiniPlano` (`src/components/laboratorios/MiniPlano.tsx`) renderiza el `layoutJson` persistido como cuadrícula accesible. No escribe cambios ni requiere endpoint: recibe datos ya hidratados del laboratorio.

```tsx
<MiniPlano laboratorio={laboratorio} modo="ver" equiposResaltados={[12, 15]} compacto />
<MiniPlano laboratorio={laboratorio} modo="uno" seleccion={seleccion} onSeleccionar={setSeleccion} />
<MiniPlano laboratorio={laboratorio} modo="varios" seleccion={seleccion} onSeleccionar={setSeleccion} />
<MiniPlano laboratorio={laboratorio} modo="marcar" equipoMarcado={12} />
```

`laboratorio` acepta `id`, `nombre`, `layoutJson` y opcionalmente `equipos` para informar los no ubicados. `ver` resalta `equiposResaltados`; `marcar` anima `equipoMarcado` hasta el primer movimiento/tacto o 8 segundos; `uno` devuelve arreglo de cero o un ID; `varios` alterna IDs y ofrece «Todo el laboratorio» e «Invertir». `compacto` reduce relleno; `etiquetaAccesible` reemplaza el nombre accesible del plano.

La marca usa contorno y pulso, con alternativa estática cuando `prefers-reduced-motion` está activo. Fila y posición son base 1: índice vertical + 1 e índice horizontal + 1 (incluidos pasillos/slots vacíos, como la cuadrícula del editor). El helper está en `src/lib/miniplano.ts`.

Demo de QA interna: `/admin/minimapa-demo`, restringida al rol ADMIN. El GET de laboratorios hidrata equipos en `slot.equipo`; los slots legacy pueden conservar solo `equipoId`, por lo que se recomienda pasar también `equipos` para detectar los no ubicados.
