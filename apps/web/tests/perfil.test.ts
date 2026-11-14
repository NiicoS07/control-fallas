import assert from "node:assert/strict";
import test from "node:test";
import { validarPerfilEntrada, etiquetaRol, inicialesPerfil } from "../src/lib/usuarios/perfil";
import { mapearNombresUsuarios, resolverNombresUsuariosEnLote } from "../src/lib/usuarios/nombres";

test("valida los campos editables y normaliza espacios", () => {
  assert.deepEqual(validarPerfilEntrada({ nombre: " Ana ", apellido: " Soto ", telefono: "+56 9 1234 5678", version: 4 }), {
    ok: true,
    value: { nombre: "Ana", apellido: "Soto", telefono: "+56 9 1234 5678", version: 4 },
  });
  assert.equal(validarPerfilEntrada({ nombre: "", apellido: "Soto", telefono: "912345678", version: 1 }).ok, false);
  assert.equal(validarPerfilEntrada({ nombre: "Ana", apellido: "Soto", telefono: "teléfono", version: 1 }).ok, false);
  assert.equal(validarPerfilEntrada({ nombre: "Ana", apellido: "", telefono: "912345678", version: 1, email: "evil@example.test" }).ok, false);
});

test("formatos de perfil son legibles", () => {
  assert.equal(inicialesPerfil("Ana", "Soto"), "AS");
  assert.equal(etiquetaRol("SOPORTE_TECNICO"), "Soporte técnico");
  assert.equal(etiquetaRol("UNKNOWN"), "Usuario");
});

test("mapea nombres actuales por id y conserva nombre completo", () => {
  const names = mapearNombresUsuarios([
    { id: "u1", nombre: "Ana", apellido: "Soto" },
    { id: "u2", nombre: "Luis", apellido: null },
  ]);
  assert.ok(names instanceof Map);
  assert.equal(names.get("u1"), "Ana Soto");
  assert.equal(names.get("u2"), "Luis");
  assert.equal(names.has("deleted"), false);
});


test("resuelve todos los ids en una sola consulta agrupada", async () => {
  let consultas = 0;
  const names = await resolverNombresUsuariosEnLote(["u1", "u2", "u1", null], async (ids) => {
    consultas += 1;
    assert.deepEqual(ids, ["u1", "u2"]);
    return [{ id: "u1", nombre: "Ana", apellido: "Soto" }, { id: "u2", nombre: "Luis", apellido: null }];
  });
  assert.equal(consultas, 1);
  assert.equal(names.get("u1"), "Ana Soto");
});
