import assert from "node:assert/strict";
import test from "node:test";
import { esClicNormal } from "../src/lib/esClicNormal";

const normal = { button: 0, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, defaultPrevented: false };

test("acepta clic izquierdo sin modificadores", () => assert.equal(esClicNormal(normal), true));
test("no intercepta modificadores ni botones alternativos", () => {
  for (const cambio of [{ ctrlKey: true }, { metaKey: true }, { shiftKey: true }, { altKey: true }, { button: 1 }, { button: 2 }, { defaultPrevented: true }]) {
    assert.equal(esClicNormal({ ...normal, ...cambio }), false);
  }
});
