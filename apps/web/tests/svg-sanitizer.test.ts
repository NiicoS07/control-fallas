import assert from 'node:assert/strict';
import test from 'node:test';

import { looksLikeSvg, sanitizeSvg, SvgSanitizeError } from '../src/lib/platform/svg-sanitizer';

const enc = (s: string) => new TextEncoder().encode(s);
const dec = (b: Uint8Array) => new TextDecoder().decode(b);

const CLEAN = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect x="1" y="1" width="8" height="8" fill="#1D3A6B"/></svg>';

test('keeps a clean svg and adds the namespace when missing', () => {
  const out = dec(sanitizeSvg(enc(CLEAN)));
  assert.match(out, /^<svg /);
  assert.match(out, /xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
  assert.match(out, /viewBox="0 0 10 10"/);
  assert.match(out, /fill="#1D3A6B"/);
  assert.match(dec(sanitizeSvg(enc('<svg viewBox="0 0 1 1"><circle r="1"/></svg>'))), /xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
});

test('drops scripts, event handlers, foreignObject, external refs and unsafe styles', () => {
  const dirty = `<?xml version="1.0"?><!-- c --><svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)">
    <script>alert(1)</script>
    <foreignObject><iframe src="https://evil.test"/></foreignObject>
    <style>@import url(https://evil.test/x.css);</style>
    <image href="https://evil.test/x.png"/>
    <use href="https://evil.test/sprite.svg#a"/>
    <a href="javascript:alert(1)"><rect width="1" height="1"/></a>
    <rect width="1" height="1" onclick="alert(1)" fill="url(https://evil.test/x)" style="fill:#fff;background:url(https://evil.test);stroke:javascript:alert(1)"/>
    <linearGradient id="g" href="#other"><stop offset="0" stop-color="#fff"/></linearGradient>
    <path d="M0 0L1 1" fill="url(#g)"/>
  </svg>`;
  const out = dec(sanitizeSvg(enc(dirty)));
  for (const forbidden of ['script', 'alert', 'foreignObject', 'iframe', 'evil', 'onload', 'onclick', 'style>', '<image', '<use', '<a ', 'javascript']) {
    assert.ok(!out.includes(forbidden), `no debe contener ${forbidden}: ${out}`);
  }
  assert.match(out, /style="fill:#fff"/);
  assert.match(out, /fill="url\(#g\)"/);
  assert.match(out, /href="#other"/);
});

test('rejects DTD/entities, non-svg roots and invalid utf-8', () => {
  assert.throws(() => sanitizeSvg(enc('<!DOCTYPE svg [<!ENTITY a "b">]><svg xmlns="http://www.w3.org/2000/svg">&a;</svg>')), SvgSanitizeError);
  assert.throws(() => sanitizeSvg(enc('<html><body/></html>')), SvgSanitizeError);
  assert.throws(() => sanitizeSvg(new Uint8Array([0xff, 0xfe, 0x00])), SvgSanitizeError);
});

test('looksLikeSvg distinguishes svg from other content', () => {
  assert.equal(looksLikeSvg(enc(CLEAN)), true);
  assert.equal(looksLikeSvg(enc('<?xml version="1.0"?>\n<!-- x -->\n<svg viewBox="0 0 1 1"/>')), true);
  assert.equal(looksLikeSvg(enc('<html></html>')), false);
  assert.equal(looksLikeSvg(new Uint8Array([0x89, 0x50, 0x4e, 0x47])), false);
});
