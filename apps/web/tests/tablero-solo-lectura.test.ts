import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

/**
 * El tablero es de solo lectura (decisión del usuario, 2026-10-26): los
 * estados avanzan por el proceso normal (la app móvil), no arrastrando
 * tarjetas. No hay forma de montar el componente sin un navegador (este repo
 * no tiene jsdom ni Testing Library), así que lo que se puede verificar sin
 * eso es que el código fuente de la vista no ofrece ningún camino hacia un
 * cambio de estado: nada de `@dnd-kit`, ningún `fetch` a los comandos de
 * transición, y que el módulo compartido con la API ya no expone el mapa de
 * transiciones que usaba el arrastre.
 */

const testDir = path.dirname(fileURLToPath(import.meta.url));
const tableroDir = path.resolve(testDir, '../src/app/tablero');
const leer = (archivo: string) => fs.readFileSync(path.join(tableroDir, archivo), 'utf8');

/** Los tres archivos de la vista: el que orquesta y los dos que dibuja. */
const ARCHIVOS_TABLERO = ['TableroReportes.tsx', 'TarjetaTicket.tsx', 'ColumnaTablero.tsx'];

test('la vista del tablero no importa dnd-kit', () => {
  for (const archivo of ARCHIVOS_TABLERO) {
    const fuente = leer(archivo);
    assert.ok(!fuente.includes('@dnd-kit'), `${archivo} no debería depender de @dnd-kit`);
  }
});

test('la vista del tablero no llama a los comandos de transición de estado', () => {
  // Los tres archivos, no solo el que orquesta: hoy `TarjetaTicket.tsx` y
  // `ColumnaTablero.tsx` solo reciben callbacks y no llaman a ningún
  // endpoint, pero si alguno agregara una acción de cambio de estado en el
  // futuro, este barrido tiene que detectarla igual.
  for (const archivo of ARCHIVOS_TABLERO) {
    const fuente = leer(archivo);
    for (const comando of ['/asignar', '/liberar', '/close', '/cancelar']) {
      assert.ok(!fuente.includes(comando), `${archivo} no debería invocar el comando ${comando}`);
    }
  }
  // El único PATCH que la vista sigue haciendo es el de prioridad, que no es
  // un cambio de estado.
  assert.ok(leer('TableroReportes.tsx').includes('/prioridad'));
});

test('el modal de confirmación de transición ya no existe', () => {
  assert.equal(fs.existsSync(path.join(tableroDir, 'ModalTransicion.tsx')), false);
});

test('la geometría del arrastre con teclado ya no existe', () => {
  const tecladoPath = path.resolve(testDir, '../src/lib/tablero/teclado.ts');
  assert.equal(fs.existsSync(tecladoPath), false);
});

test('el módulo compartido con la API ya no expone un mapa de transiciones', async () => {
  const modulo = (await import('../src/lib/tablero/columnas')) as Record<string, unknown>;
  for (const simbolo of ['evaluarTransicion', 'columnasDestino', 'MOVIMIENTOS']) {
    assert.equal(modulo[simbolo], undefined, `columnas.ts no debería exportar ${simbolo}`);
  }
  // Lo que sí sigue haciendo falta, porque lo usa la ruta del tablero.
  assert.equal(typeof modulo.ordenarColumna, 'function');
});
