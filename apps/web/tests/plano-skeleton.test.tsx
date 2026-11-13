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
  assert.match(html, /border-zinc-200 bg-white/);
  assert.doesNotMatch(html, /lucide-projector|Projector/);
});

test("el modo mapa mantiene filas centradas y celdas responsivas", () => {
  const html = renderToStaticMarkup(<PlanoSkeleton columnas={5} filas={2} geometria="mapa-pisos" huecos={[1, 6]} />);
  assert.equal((html.match(/h-11 w-11/g) ?? []).length, 10);
  assert.equal((html.match(/flex justify-center gap-2 sm:gap-3/g) ?? []).length, 2);
  assert.match(html, /md:h-\[4\.5rem\] md:w-\[4\.5rem\]/);
});
