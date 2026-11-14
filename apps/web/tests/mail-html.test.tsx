import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { render } from "@react-email/render";
import { ActivationEmail } from "../src/lib/email/templates/activation";
import { ResetPasswordEmail } from "../src/lib/email/templates/reset-password";
import { TenantMailEmail } from "../src/lib/email/templates/tenant-mail";
import { resolverLogoParaCorreo } from "../src/lib/email/logo-inline";

const branding = {
  displayName: "Instituto Demo",
  logoUrl: "https://example.org/logo.png",
  primaryColor: "#123456",
  accentColor: "#234567",
  logoFondoActivo: true,
  logoFondoColor: "#ffffff",
};

test("las tres plantillas usan color en línea y escapan contenido", async () => {
  const templates = [
    React.createElement(ActivationEmail, {
      nombre: "<script>alert(1)</script>",
      activationUrl: "https://example.org/activate?a=1&b=2",
      rol: "<img src=x>",
    }),
    React.createElement(ResetPasswordEmail, {
      nombre: "<script>alert(1)</script>",
      resetUrl: "https://example.org/reset?a=1&b=2",
    }),
    React.createElement(TenantMailEmail, {
      greeting: "<script>hola</script>",
      bodyText: "<img src=x>",
      buttonText: "Abrir",
      buttonUrl: "https://example.org/a",
      footer: "<svg onload=alert(1)>",
      branding,
    }),
  ];
  for (const template of templates) {
    const html = await render(template);
    assert.match(html, /background-color:\s*#[\da-f]{6}/i);
    assert.doesNotMatch(html, /<style\b/i);
    assert.doesNotMatch(html, /<script|<svg|<img src=x>/i);
    assert.match(html, /&lt;/);
  }
  const html = await render(templates[2]);
  assert.match(html, /https:\/\/example\.org\/logo\.png/);
  const noLogo = await render(
    React.createElement(TenantMailEmail, {
      greeting: "Hola",
      bodyText: "Texto",
      buttonText: "Ir",
      buttonUrl: "https://example.org",
      footer: "Pie",
      branding: { ...branding, logoUrl: null },
    }),
  );
  assert.doesNotMatch(noLogo, /<img\b/);
});

test("texto plano conserva enlace y omite etiquetas HTML", async () => {
  const plain = await render(
    React.createElement(TenantMailEmail, {
      greeting: "Hola",
      bodyText: "Texto seguro",
      buttonText: "Continuar",
      buttonUrl: "https://example.org/path",
      footer: "Pie",
      branding,
    }),
    { plainText: true },
  );
  assert.match(plain, /https:\/\/example\.org\/path/);
  assert.doesNotMatch(plain, /<\/?[a-z][^>]*>/i);
});

test("decide CID para logo privado y URL para público", () => {
  assert.deepEqual(
    resolverLogoParaCorreo(
      "http://192.168.1.5:3000/api/public/branding-assets/asset1",
    ),
    {
      tipo: "cid",
      cid: "branding-asset1@control-fallas",
      assetId: "asset1",
    },
  );
  assert.deepEqual(resolverLogoParaCorreo("https://cdn.example.org/logo.png"), {
    tipo: "url",
    src: "https://cdn.example.org/logo.png",
  });
  assert.equal(resolverLogoParaCorreo(null), null);
});

test("las plantillas por omisión usan el logo y los colores de la institución cuando se entregan", async () => {
  const conMarca = [
    React.createElement(ActivationEmail, {
      nombre: "Ana",
      activationUrl: "https://example.org/activate",
      rol: "Soporte",
      branding,
    }),
    React.createElement(ResetPasswordEmail, {
      nombre: "Ana",
      resetUrl: "https://example.org/reset",
      branding,
    }),
  ];

  for (const plantilla of conMarca) {
    const html = await render(plantilla);
    assert.match(html, /#123456/, "usa el color primario de la institución");
    assert.match(html, /#234567/, "usa el color de acento de la institución");
    assert.match(html, /Instituto Demo/);
    assert.match(html, /https:\/\/example\.org\/logo\.png/);
  }
});

test("sin marca entregada las plantillas por omisión siguen siendo genéricas", async () => {
  const html = await render(
    React.createElement(ActivationEmail, {
      nombre: "Ana",
      activationUrl: "https://example.org/activate",
      rol: "Soporte",
    }),
  );
  assert.doesNotMatch(html, /Instituto Demo/);
  assert.doesNotMatch(html, /<img/);
});
