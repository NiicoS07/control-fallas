import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import PlanoSkeleton from "../src/components/laboratorios/PlanoSkeleton";

test("PlanoSkeleton reserva celdas accesibles y reduce movimiento", () => {
  const html = renderToStaticMarkup(<PlanoSkeleton columnas={4} filas={3} huecos={[1]} />);
  assert.match(html, /aria-busy="true"/);
  assert.match(html, /aria-label="Cargando plano"/);
  assert.equal((html.match(/aspect-square/g) ?? []).length, 12);
  assert.match(html, /motion-reduce:animate-none/);
  assert.match(html, /border-dashed/);
  assert.match(html, /lucide-projector/);
});
