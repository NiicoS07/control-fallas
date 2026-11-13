import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import PlanoSkeleton from "../src/components/laboratorios/PlanoSkeleton";

test("PlanoSkeleton SSR entrega un bloque con dimensiones y shimmer", () => {
  const html = renderToStaticMarkup(<PlanoSkeleton columnas={4} filas={3} huecos={[1]} />);
  assert.match(html, /aria-busy="true"/);
  assert.match(html, /aria-label="Cargando plano"/);
  assert.match(html, /class="[^"]*skeleton-shimmer plano-skeleton/);
  assert.match(html, /width:300px;height:228px/);
  assert.doesNotMatch(html, /aspect-square|border-|shadow|grid/);
  assert.doesNotMatch(html, /lucide-projector|Projector/);
});

test("el modo mapa incluye medidas SSR y breakpoints para dos filas", () => {
  const html = renderToStaticMarkup(<PlanoSkeleton columnas={5} filas={2} geometria="mapa-pisos" huecos={[1, 6]} />);
  assert.match(html, /width:264px;height:113\.6px/);
  assert.match(html, /--plan-width-sm:336px/);
  assert.match(html, /--plan-height-md:168px/);
  assert.doesNotMatch(html, /grid|border-|shadow-inner/);
});
