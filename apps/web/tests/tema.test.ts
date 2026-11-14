import assert from "node:assert/strict";
import test from "node:test";
import { normalizarPreferenciaTema, resolverTema } from "../src/lib/tema";

test("sin preferencia válida se sigue el sistema", () => {
  assert.equal(normalizarPreferenciaTema(null), "system");
  assert.equal(normalizarPreferenciaTema("morado"), "system");
  assert.equal(normalizarPreferenciaTema("dark"), "dark");
  assert.equal(normalizarPreferenciaTema("light"), "light");
  assert.equal(normalizarPreferenciaTema("system"), "system");
});

test("el tema guardado manda sobre el sistema", () => {
  // El caso del parpadeo: sistema oscuro pero tema guardado en claro.
  assert.equal(resolverTema("light", true), "light");
  assert.equal(resolverTema("dark", false), "dark");
});

test("con «Sistema» se sigue lo que diga el sistema", () => {
  assert.equal(resolverTema("system", true), "dark");
  assert.equal(resolverTema("system", false), "light");
});
