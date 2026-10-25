import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { sanitizeSvgFileForRaster } from '../src/app/platform/_lib/rasterize-logo';

/**
 * `rasterizeLogoToPng` en si mismo necesita `Image`/`canvas`, que no existen
 * en este runtime de Node (y este repo no agrega jsdom/node-canvas solo para
 * probarlo). Lo que si se puede — y lo que importa para el hallazgo de la
 * revision fria — es probar en aislamiento el paso que decide QUE bytes se
 * van a rasterizar: `sanitizeSvgFileForRaster` nunca llama a `Image`/canvas,
 * solo lee el archivo y, si es SVG, lo pasa por el mismo saneador que usa el
 * servidor. Si este test pasa, el SVG que `rasterizeLogoToPng` termina
 * dibujando en el canvas es siempre el saneado, nunca el crudo.
 */

function svgFile(markup: string, name = 'logo.svg') {
  return new File([new TextEncoder().encode(markup)], name, { type: 'image/svg+xml' });
}

test('sanitizeSvgFileForRaster: un SVG con <script> y <image> embebidos sale sin ninguno de los dos', async () => {
  const dirty = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 4" onload="alert(1)">'
    + '<script>alert(1)</script>'
    + '<image href="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR4AWMAAQAABQABDQottAAAAABJRU5ErkJggg==" x="0" y="0" width="4" height="4"/>'
    + '<rect width="4" height="4" fill="#1D3A6B"/>'
    + '</svg>';
  const sanitized = await sanitizeSvgFileForRaster(svgFile(dirty));
  const text = await sanitized.text();
  assert.ok(!/script|<image|onload|alert/i.test(text), `el SVG que se rasteriza debe estar saneado: ${text}`);
  assert.ok(text.includes('<rect'), 'el contenido permitido debe conservarse');
  assert.equal(sanitized.type, 'image/svg+xml');
});

test('sanitizeSvgFileForRaster: un SVG invalido (DTD/entidades) se rechaza antes de llegar al canvas', async () => {
  const withDtd = '<!DOCTYPE svg [<!ENTITY x "y">]><svg xmlns="http://www.w3.org/2000/svg"><rect width="1" height="1"/></svg>';
  await assert.rejects(() => sanitizeSvgFileForRaster(svgFile(withDtd)));
});

test('sanitizeSvgFileForRaster: el logo real de INACAP (clase + <style>) sale con el cuadrado rojo en linea', async () => {
  const markup = readFileSync(path.resolve(__dirname, './fixtures/logo-inacap-style-clases.svg'), 'utf8');
  const sanitized = await sanitizeSvgFileForRaster(svgFile(markup, 'logo-inacap-style-clases.svg'));
  const text = await sanitized.text();
  // Esto es lo que rasterizeLogoToPng dibuja en el canvas: si este SVG tiene el fill correcto en
  // linea, el PNG resultante tiene el cuadrado rojo (ver el ticket svg-style-clases).
  assert.match(text, /<polygon[^>]*style="fill:#e31c19"/);
  assert.ok(!text.includes('<style'), `el SVG a rasterizar no debe tener <style>: ${text}`);
  assert.ok(!/\bclass=/.test(text), `el SVG a rasterizar no debe tener class=: ${text}`);
});

test('sanitizeSvgFileForRaster: un archivo que no es SVG (PNG/WebP) se devuelve sin tocar', async () => {
  const pngLike = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], 'logo.png', { type: 'image/png' });
  const result = await sanitizeSvgFileForRaster(pngLike);
  assert.equal(result, pngLike, 'un archivo no-SVG no deberia pasar por el saneador ni reconstruirse');
});
