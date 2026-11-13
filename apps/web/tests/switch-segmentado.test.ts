import test from "node:test";
import assert from "node:assert/strict";
import { contrastRatio } from "@control-fallas/shared";
import {
  COLOR_PRIMARIO_SWITCH_FALLBACK,
  coloresSwitchDeshabilitado,
  resolverColoresSwitchDeshabilitado,
} from "../src/lib/switch-segmentado";

test("calcula colores deshabilitados con contraste legible en ambos temas", () => {
  for (const primario of ["#A31427", "#1D3A6B", "#F4C300", "#FFFFFF"]) {
    for (const oscuro of [false, true]) {
      const colores = coloresSwitchDeshabilitado(primario, oscuro);
      assert.ok(colores);
      assert.ok(contrastRatio(colores.texto, colores.fondo) >= 4.5);
      assert.notEqual(colores.fondo, primario);
    }
  }
});

test("resuelve primario inválido con el color de respaldo y mantiene contraste", () => {
  for (const oscuro of [false, true]) {
    const fallback = resolverColoresSwitchDeshabilitado("no-es-un-color", oscuro);
    const esperado = resolverColoresSwitchDeshabilitado(COLOR_PRIMARIO_SWITCH_FALLBACK, oscuro);
    assert.deepEqual(fallback, esperado);
    assert.ok(contrastRatio(fallback.texto, fallback.fondo) >= 4.5);
  }
});
