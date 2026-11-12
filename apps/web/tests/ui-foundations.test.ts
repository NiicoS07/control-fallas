import assert from "node:assert/strict";
import { test } from "node:test";
import { campoFormularioProps } from "@/components/ui/CampoFormulario";

test("campoFormularioProps aplica estilos accesibles y conserva las clases del consumidor", () => {
  const props = campoFormularioProps({
    type: "search",
    className: "custom-width",
    placeholder: "Buscar",
  }, true);

  assert.equal(props.type, "search");
  assert.equal(props.placeholder, "Buscar");
  assert.equal(props["aria-invalid"], true);
  assert.match(props.className ?? "", /custom-width/);
  assert.match(props.className ?? "", /border-red-500/);
});

test("campoFormularioProps deja el campo válido sin aria-invalid", () => {
  const props = campoFormularioProps({ type: "text" });

  assert.equal(props["aria-invalid"], undefined);
  assert.match(props.className ?? "", /focus:ring-2/);
});
