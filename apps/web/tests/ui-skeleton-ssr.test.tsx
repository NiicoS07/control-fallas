import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Skeleton, SkeletonBoard, SkeletonForm, SkeletonList, SkeletonTable } from "../src/components/ui/Skeleton";

test("las primitivas SSR anuncian espera y emiten dimensiones y filas desde el HTML inicial", () => {
  const html = renderToStaticMarkup(
    <><Skeleton className="h-7 w-32" /><SkeletonTable rows={3} columns={4} />
      <SkeletonList rows={2} /><SkeletonBoard columns={2} cards={2} /><SkeletonForm fields={3} /></>,
  );
  assert.equal((html.match(/aria-busy="true"/g) ?? []).length, 4);
  assert.match(html, /class="skeleton-shimmer rounded-md h-7 w-32"/);
  assert.match(html, /class="flex h-12 gap-4 overflow-hidden px-4 py-3"/);
  assert.equal((html.match(/class="[^"]*my-auto h-3\.5 flex-1/g) ?? []).length, 12);
  assert.equal((html.match(/class="[^"]*h-4 w-2\/5/g) ?? []).length, 2);
  assert.match(html, /h-11 w-full rounded-lg/);
});

test("el shimmer respeta prefers-reduced-motion y permanece estático al reducir movimiento", () => {
  const css = readFileSync(new URL("../src/app/globals.css", import.meta.url), "utf8");
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)[\s\S]*?\.skeleton-shimmer\s*\{\s*animation:\s*none/);
});
