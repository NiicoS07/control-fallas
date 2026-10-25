import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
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

// --- `<style>` por clase (logo real de INACAP) ---

const INACAP_FIXTURE_PATH = path.resolve(__dirname, './fixtures/logo-inacap-style-clases.svg');

test('sanitizeSvg: inlinea una regla simple por clase del logo real de INACAP', () => {
  const bytes = readFileSync(INACAP_FIXTURE_PATH);
  const out = dec(sanitizeSvg(new Uint8Array(bytes)));
  assert.match(out, /<polygon[^>]*style="fill:#e31c19"/);
  assert.ok(!out.includes('<style'), `no debe quedar <style>: ${out}`);
  assert.ok(!/\bclass=/.test(out), `no debe quedar class=: ${out}`);
});

test('sanitizeSvg: precedencia — ultima regla gana, inline y atributo de presentacion no se pisan, clase inexistente', () => {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><defs><style>
    .a, .b { fill: #111111; stroke: #222222; }
    .a { fill: #333333; }
    .only-fill { fill: #999999; }
  </style></defs>
    <rect class="a b" width="1" height="1"/>
    <rect class="only-fill" style="fill:#abcabc" width="1" height="1"/>
    <rect class="only-fill" fill="#fedfed" width="1" height="1"/>
    <rect class="does-not-exist" width="1" height="1"/>
  </svg>`;
  const out = dec(sanitizeSvg(enc(svg)));
  // ".a" esta en dos reglas ("a, b" y luego "a" sola): para "fill" gana la ultima regla del
  // stylesheet (#333333), sin importar el orden "a b" del atributo class; "stroke" solo lo
  // fija la primera regla, asi que se conserva.
  assert.match(out, /<rect width="1" height="1" style="fill:#333333;stroke:#222222"\/>/);
  // style="" inline existente no se pisa: "only-fill" pone fill, pero ya hay uno inline.
  assert.match(out, /<rect style="fill:#abcabc" width="1" height="1"\/>/);
  // atributo de presentacion existente (fill=) no se pisa, y al quedar sin nada que agregar
  // no se crea un style="" vacio.
  assert.match(out, /<rect fill="#fedfed" width="1" height="1"\/>/);
  assert.ok(!/<rect fill="#fedfed"[^/]*style=/.test(out), `no debe agregar style junto al fill existente: ${out}`);
  // clase sin ninguna regla que la alcance: no agrega style.
  assert.match(out, /<rect width="1" height="1"\/>/);
  assert.ok(!out.includes('<style'));
  assert.ok(!/\bclass=/.test(out));
});

test('sanitizeSvg: descarta selectores que no son una clase simple', () => {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><defs><style>
    rect { fill: #111111; }
    #ida { fill: #222222; }
    .a rect { fill: #333333; }
    * { fill: #444444; }
    .a:hover { fill: #555555; }
    .ok { fill: #666666; }
  </style></defs><rect class="a ok" width="1" height="1"/></svg>`;
  const out = dec(sanitizeSvg(enc(svg)));
  assert.match(out, /style="fill:#666666"/, `solo .ok debe aplicar: ${out}`);
  assert.ok(!out.includes('#111111') && !out.includes('#222222') && !out.includes('#333333') && !out.includes('#444444') && !out.includes('#555555'));
});

test('sanitizeSvg: ataques en reglas por clase quedan fuera', () => {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><defs><style>
    @import url(https://evil.test/x.css);
    @font-face { font-family: 'x'; src: url(https://evil.test/x.woff); }
    @media screen { .cls-1 { fill: #000000; } }
    .cls-1 { fill: url(javascript:alert(1)); stroke: expression(alert(1)); }
    .cls-2 { behavior: url(evil.htc); -moz-binding: url(evil.xml#x); fill: #777777; }
    .cls-3 { fill: \\6a avascript:alert(1); }
  </style></defs>
    <rect class="cls-1" width="1" height="1"/>
    <rect class="cls-2" width="1" height="1"/>
    <rect class="cls-3" width="1" height="1"/>
  </svg>`;
  const out = dec(sanitizeSvg(enc(svg)));
  for (const forbidden of ['evil', 'javascript', 'expression', 'behavior', '-moz-binding', '\\6a', '@import', '@font-face', '@media', '<style']) {
    assert.ok(!out.includes(forbidden), `no debe contener ${forbidden}: ${out}`);
  }
  // cls-2 descarta behavior/-moz-binding (no estan en la allowlist) pero conserva fill, que si lo esta.
  assert.match(out, /<rect width="1" height="1" style="fill:#777777"\/>/);
  // cls-1 y cls-3 no dejan ninguna declaracion segura: sin style.
  assert.match(out, /<rect width="1" height="1"\/>/);
});

test('sanitizeSvg: </style><script> no sobrevive — el parser XML ya cierra la etiqueta', () => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><defs><style>.a{fill:#123456}</style><script>alert(1)</script></defs><rect class="a" width="1" height="1"/></svg>';
  const out = dec(sanitizeSvg(enc(svg)));
  assert.ok(!/script|alert/i.test(out), `no debe contener script/alert: ${out}`);
  assert.match(out, /style="fill:#123456"/);
});

test('sanitizeSvg: limites contra abuso en <style> — texto gigante y demasiadas reglas/declaraciones', () => {
  const hugeStyle = `.a{${'fill:#000000;'.repeat(60_000)}}`;
  assert.throws(
    () => sanitizeSvg(enc(`<svg xmlns="http://www.w3.org/2000/svg"><defs><style>${hugeStyle}</style></defs></svg>`)),
    SvgSanitizeError,
  );

  const manyRules = Array.from({ length: 300 }, (_, i) => `.c${i}{fill:#000000}`).join('\n');
  assert.throws(
    () => sanitizeSvg(enc(`<svg xmlns="http://www.w3.org/2000/svg"><defs><style>${manyRules}</style></defs></svg>`)),
    SvgSanitizeError,
  );

  const manyDeclarations = `.a{${Array.from({ length: 1500 }, (_, i) => `fill:#${(i % 10).toString().repeat(6)}`).join(';')}}`;
  assert.throws(
    () => sanitizeSvg(enc(`<svg xmlns="http://www.w3.org/2000/svg"><defs><style>${manyDeclarations}</style></defs></svg>`)),
    SvgSanitizeError,
  );
});

// --- Endurecimiento (revision fria de be75378) ---

test('sanitizeSvg: font-family con nombres entre comillas se normaliza, cualquier otra comilla literal se rechaza', () => {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><defs><style>
    .quoted { font-family: 'Arial Black', "Helvetica Neue", Verdana; }
    .mismatched { font-family: 'Arial Black"; }
    .embedded { font-family: 'Arial "Black'; }
    .quote-elsewhere { fill: "red; stroke: red"; }
  </style></defs>
    <text class="quoted">a</text>
    <text class="mismatched">b</text>
    <text class="embedded">c</text>
    <rect class="quote-elsewhere" width="1" height="1"/>
  </svg>`;
  const out = dec(sanitizeSvg(enc(svg)));
  // Illustrator/Inkscape exportan font-family con nombres entre comillas: se conservan sin
  // comillas en vez de descartar la declaracion entera.
  assert.match(out, /<text style="font-family:Arial Black, Helvetica Neue, Verdana">a<\/text>/);
  // comillas que no delimitan un nombre completo (desparejadas o anidadas) no son "un nombre
  // con comillas": se rechazan como cualquier otra comilla literal.
  assert.match(out, /<text>b<\/text>/);
  assert.match(out, /<text>c<\/text>/);
  // cualquier otra propiedad con una comilla literal se rechaza completa, sin confiar en que
  // el serializador la vuelva a escapar correctamente aguas abajo.
  assert.match(out, /<rect width="1" height="1"\/>/);
  assert.ok(!out.includes('"red') && !out.includes("red'"));
});

test('sanitizeSvg: un class= mas largo que MAX_ATTR_LENGTH se ignora, igual que cualquier otro atributo fuera de rango', () => {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><defs><style>.ok{fill:#e31c19}</style></defs>
    <rect class="${'x'.repeat(200_001)} ok" width="1" height="1"/>
  </svg>`;
  const out = dec(sanitizeSvg(enc(svg)));
  assert.match(out, /<rect width="1" height="1"\/>/, `class demasiado largo no debe aplicar ninguna regla: ${out}`);
  assert.ok(!out.includes('#e31c19'));
});
