import assert from "node:assert/strict";
import { test } from "node:test";
import { cargarOpcionesMantenciones, cargarResumenYLista } from "../src/lib/mantenciones/cargas";
import { apiFetch } from "../src/lib/api/client";

test("la carga inicial solicita una vez resumen, lista, categorías y laboratorios; un filtro añade solo un par", async () => {
  const urls: string[] = [];
  const fetcher = async (input: RequestInfo | URL) => {
    urls.push(String(input));
    return new Response("{}", { status: 200, headers: { "content-type": "application/json" } });
  };

  await Promise.all([
    cargarResumenYLista("fechaInicio=2026-06-01&fechaFin=2026-11-11", 1, 20, fetcher),
    cargarOpcionesMantenciones(fetcher),
  ]);
  assert.equal(urls.length, 4);
  assert.equal(urls.filter((url) => url.startsWith("/api/mantenciones/resumen?")).length, 1);
  assert.equal(urls.filter((url) => url.startsWith("/api/mantenciones?")).length, 1);
  assert.equal(urls.filter((url) => url === "/api/mantenciones/categorias").length, 1);
  assert.equal(urls.filter((url) => url === "/api/laboratorios").length, 1);

  await cargarResumenYLista("fechaInicio=2026-06-01&fechaFin=2026-11-11&clase=PREVENTIVA", 1, 20, fetcher);
  assert.equal(urls.length, 6);
  assert.equal(urls.filter((url) => url.startsWith("/api/mantenciones/resumen?")).length, 2);
  assert.equal(urls.filter((url) => url.startsWith("/api/mantenciones?")).length, 2);
  assert.equal(urls.filter((url) => url === "/api/mantenciones/categorias").length, 1);
  assert.equal(urls.filter((url) => url === "/api/laboratorios").length, 1);
});

test("apiFetch no reintenta una solicitud cancelada", async () => {
  const originalFetch = globalThis.fetch;
  const controller = new AbortController();
  let llamadas = 0;
  globalThis.fetch = async (_input, init) => {
    llamadas += 1;
    if (init?.signal?.aborted) throw new DOMException("Aborted", "AbortError");
    return new Response("{}", { status: 200, headers: { "content-type": "application/json" } });
  };
  controller.abort();
  try {
    await assert.rejects(apiFetch("/api/mantenciones", { signal: controller.signal }), { name: "AbortError" });
    assert.equal(llamadas, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
