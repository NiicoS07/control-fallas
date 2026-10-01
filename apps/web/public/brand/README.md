# Control de Fallas — Kit de marca

Plataforma de gestión de incidencias en laboratorios computacionales.

## Concepto (para la memoria de título)

El símbolo está formado por dos bloques redondeados desplazados entre sí dentro de un cuadrado. Representa una **falla**, entendida como el desplazamiento de un orden que antes estaba alineado, y su registro dentro de un sistema estructurado. En la animación, el bloque inferior se desliza hasta alinearse con el superior: la falla queda **reparada**.

## Contenido

| Carpeta | Qué hay |
|---|---|
| `simbolo/svg` y `simbolo/png` | Símbolo en 3 versiones (original, sobre azul, sobre oscuro) e isotipo monocromo (azul, blanco, negro) |
| `imagotipo/svg` y `imagotipo/png` | Símbolo + nombre, con y sin descriptor, en las 3 versiones |
| `favicon` | `favicon.svg`, `favicon.ico`, PNG de 16/32/48, `apple-touch-icon.png`, `icon-192.png`, `icon-512.png` |
| `colores/tokens.css` | Variables CSS de color para tema claro y oscuro |
| `preview` | Hoja con todas las versiones sobre su fondo |

El texto de los imagotipos está convertido a trazados (tipografía Inter SemiBold y Regular), así que los SVG se ven igual en cualquier equipo sin instalar la fuente. Los PNG tienen fondo transparente.

## Paleta

| Uso | Color |
|---|---|
| Azul profundo (marca, botones en tema claro) | `#1D3A6B` |
| Azul claro (acento del símbolo) | `#9CC3F5` |
| Tinta (texto principal, tema claro) | `#0F1F3D` |
| Gris de texto secundario | `#5B6B66` |
| Azul del símbolo sobre fondo oscuro | `#2F5FB8` |
| Acento claro sobre fondo oscuro | `#BBD6FA` |
| Botón en tema oscuro | `#3B6FD1` |

## Qué versión usar

| Fondo | Símbolo | Imagotipo |
|---|---|---|
| Blanco o gris claro | `simbolo-original` | `imagotipo-original` |
| Azul profundo (`#1D3A6B`) | `simbolo-sobre-azul` | `imagotipo-sobre-azul` |
| Oscuro o tema oscuro | `simbolo-sobre-oscuro` | `imagotipo-sobre-oscuro` |
| Un solo color (impresión, sellos) | `isotipo-mono-azul`, `-blanco` o `-negro` | — |

Regla práctica: nunca uses el símbolo original sobre el azul de la marca, porque el cuadrado se confunde con el fondo.

## Favicon en HTML

```html
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="icon" href="/favicon.ico" sizes="48x48">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
```

`favicon.svg` cambia solo a la versión para fondo oscuro cuando el navegador está en modo oscuro.

## Uso correcto

- Tamaño mínimo: símbolo a 16 px de alto, imagotipo a 24 px de alto.
- Espacio libre alrededor: al menos el alto de un bloque (aprox. 28 % del alto del símbolo).
- No deformar, no rotar, no cambiar los colores ni agregar sombras o degradados.
- El descriptor ("Gestión de incidencias en laboratorios") se usa solo en portadas, documentos y pantalla de inicio de sesión, no en la navbar.
