import assert from 'node:assert/strict';
import { readdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { resolverBreadcrumb, rutasBreadcrumb } from '../src/lib/navegacion/rutas';

const appDir = path.join(process.cwd(), 'src/app');
function pageFiles(dir = appDir): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return pageFiles(full);
    return entry.name === 'page.tsx' ? [full] : [];
  });
}
function routeFromFile(file: string): string {
  return `/${path.relative(appDir, path.dirname(file)).split(path.sep).filter(Boolean).join('/')}`;
}
function sample(pattern: string): string { return pattern.replace(/\[[^\]]+\]/g, '401'); }
function pagePatternExists(href: string): boolean {
  const target = path.join(appDir, ...href.split('/').filter(Boolean), 'page.tsx');
  if (existsSync(target)) return true;
  return pageFiles().some((file) => {
    const pattern = routeFromFile(file);
    return pattern.split('/').length === href.split('/').filter(Boolean).length + 1 && pattern.split('/').every((part, i) => part.startsWith('[') || part === href.split('/').filter(Boolean)[i]);
  });
}

test('todas las páginas tienen ruta registrada, etiqueta legible y raíz Inicio', () => {
  const missing = pageFiles().map(routeFromFile).filter((route) => !rutasBreadcrumb.some((r) => r.patron === route));
  assert.deepEqual(missing, [], `Rutas sin registro: ${missing.join(', ')}`);
  for (const route of rutasBreadcrumb.filter((r) => r.patron !== '/')) {
    const items = resolverBreadcrumb(sample(route.patron));
    assert.ok(items.length, `${route.patron} no resuelve`);
    assert.equal(items[0].etiqueta, 'Inicio');
    assert.ok(items.at(-1)!.etiqueta[0] === items.at(-1)!.etiqueta[0].toLocaleUpperCase('es'), `${route.patron} tiene etiqueta sin mayúscula inicial`);
    assert.ok(items.length > 1 && items[0].etiqueta === 'Inicio', `${route.patron} carece de padre navegable`);
    for (const item of items) if (item.href) assert.ok(pagePatternExists(item.href), `${route.patron} enlaza a página inexistente ${item.href}`);
  }
});

test('IDs dinámicos generan etiqueta de detalle legible', () => {
  assert.equal(resolverBreadcrumb('/tickets/316').at(-1)?.etiqueta, 'Ticket #316');
  assert.equal(resolverBreadcrumb('/mantenciones/programadas/2931').at(-1)?.etiqueta, 'Mantención #2931');
  assert.equal(resolverBreadcrumb('/laboratorios/401').at(-1)?.etiqueta, 'Laboratorio #401');
});

test('tablero representa la vista seleccionada', () => {
  assert.equal(resolverBreadcrumb('/tablero', new URLSearchParams('vista=mantenciones')).at(-1)?.etiqueta, 'Mantenciones programadas');
  assert.equal(resolverBreadcrumb('/tablero', new URLSearchParams('vista=reportes')).at(-1)?.etiqueta, 'Reportes');
});

test('administración queda visible y los padres sin página no se enlazan', () => {
  const items = resolverBreadcrumb('/admin/equipos/baja');
  assert.ok(items.some((item) => item.etiqueta === 'Administración' && !item.href));
  assert.ok(items.some((item) => item.etiqueta === 'Equipos' && item.href === '/admin/equipos'));
});

test('el catálogo de equipos cuelga de Administración, junto a los otros catálogos', () => {
  const items = resolverBreadcrumb('/admin/equipos/catalogo');
  assert.ok(items.some((item) => item.etiqueta === 'Administración' && !item.href));
  assert.equal(items.at(-1)?.etiqueta, 'Catálogo de equipos');
  assert.ok(!items.some((item) => item.etiqueta === 'Equipos'));
});
