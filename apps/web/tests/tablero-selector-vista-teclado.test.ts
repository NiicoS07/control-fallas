import assert from 'node:assert/strict';
import test from 'node:test';

import { indiceSiguienteTab } from '../src/lib/tablero/selector-vista-teclado';

/**
 * El movimiento de foco del selector de vista (RF041 opción B), patrón
 * WAI-ARIA de `tabs` con `roving tabindex`. Hallazgo de la revisión fría:
 * las pestañas inactivas tenían `tabIndex=-1` sin manejo de flechas, así que
 * con teclado no se podía alcanzar la otra pestaña.
 */

test('ArrowRight avanza y da la vuelta al llegar al final', () => {
  assert.equal(indiceSiguienteTab(0, 'ArrowRight', 2), 1);
  assert.equal(indiceSiguienteTab(1, 'ArrowRight', 2), 0);
});

test('ArrowLeft retrocede y da la vuelta al llegar al principio', () => {
  assert.equal(indiceSiguienteTab(1, 'ArrowLeft', 2), 0);
  assert.equal(indiceSiguienteTab(0, 'ArrowLeft', 2), 1);
});

test('Home va al primero, End al ultimo, sin importar donde estaba el foco', () => {
  assert.equal(indiceSiguienteTab(1, 'Home', 2), 0);
  assert.equal(indiceSiguienteTab(0, 'End', 2), 1);
});

test('cualquier otra tecla no mueve el foco', () => {
  for (const key of ['Enter', ' ', 'Tab', 'a', 'ArrowDown', 'ArrowUp']) {
    assert.equal(indiceSiguienteTab(0, key, 2), null, key);
  }
});

test('con una sola pestaña, Home/End y las flechas se quedan en la misma', () => {
  for (const key of ['ArrowRight', 'ArrowLeft', 'Home', 'End']) {
    assert.equal(indiceSiguienteTab(0, key, 1), 0, key);
  }
});

test('sin pestañas no hay a donde moverse', () => {
  for (const key of ['ArrowRight', 'ArrowLeft', 'Home', 'End']) {
    assert.equal(indiceSiguienteTab(0, key, 0), null, key);
  }
});
