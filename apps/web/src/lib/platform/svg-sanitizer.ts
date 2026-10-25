import { XMLBuilder, XMLParser } from 'fast-xml-parser';

/**
 * Allowlist SVG sanitizer for tenant logos. Anything not explicitly allowed is
 * dropped (elements with their whole subtree, attributes one by one); documents
 * that rely on DTDs/entities or are not an <svg> root are rejected outright.
 * The output is re-serialized from the parsed tree, so no original markup
 * (comments, processing instructions, CDATA, scripts) survives.
 *
 * Defense in depth lives elsewhere too: the asset route serves SVG with a
 * locked-down CSP + nosniff, and <img> never executes SVG scripts.
 */

export class SvgSanitizeError extends Error {}

const SVG_NS = 'http://www.w3.org/2000/svg';
const XLINK_NS = 'http://www.w3.org/1999/xlink';

const MAX_DEPTH = 32;
const MAX_NODES = 5000;
const MAX_ATTR_LENGTH = 200_000;
const MAX_STYLE_TEXT_LENGTH = 50_000;
const MAX_STYLE_RULES = 200;
const MAX_STYLE_DECLARATIONS = 1000;

const ALLOWED_ELEMENTS = new Set([
  'svg', 'g', 'defs', 'path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon',
  'linearGradient', 'radialGradient', 'stop', 'clipPath', 'mask', 'title', 'desc', 'text', 'tspan',
]);
const TEXT_ELEMENTS = new Set(['title', 'desc', 'text', 'tspan']);
const HREF_ELEMENTS = new Set(['linearGradient', 'radialGradient']);

const ALLOWED_ATTRIBUTES = new Set([
  'id', 'd', 'x', 'y', 'cx', 'cy', 'r', 'rx', 'ry', 'x1', 'x2', 'y1', 'y2', 'fx', 'fy', 'dx', 'dy', 'points',
  'width', 'height', 'viewBox', 'preserveAspectRatio', 'version', 'role', 'aria-label',
  'fill', 'fill-opacity', 'fill-rule', 'clip-rule', 'clip-path', 'mask', 'opacity', 'display', 'visibility',
  'stroke', 'stroke-width', 'stroke-opacity', 'stroke-linecap', 'stroke-linejoin', 'stroke-miterlimit',
  'stroke-dasharray', 'stroke-dashoffset', 'transform', 'offset', 'stop-color', 'stop-opacity',
  'gradientUnits', 'gradientTransform', 'spreadMethod', 'clipPathUnits', 'maskUnits', 'maskContentUnits',
  'font-family', 'font-size', 'font-weight', 'font-style', 'text-anchor', 'letter-spacing',
]);

// Presentation properties accepted inside style="…" (editors such as Inkscape/Illustrator emit them).
const ALLOWED_STYLE_PROPERTIES = new Set([
  'fill', 'fill-opacity', 'fill-rule', 'clip-rule', 'opacity', 'display', 'visibility',
  'stroke', 'stroke-width', 'stroke-opacity', 'stroke-linecap', 'stroke-linejoin', 'stroke-miterlimit',
  'stroke-dasharray', 'stroke-dashoffset', 'stop-color', 'stop-opacity',
  'font-family', 'font-size', 'font-weight', 'font-style', 'text-anchor', 'letter-spacing',
]);

const ID_PATTERN = /^[A-Za-z][\w.:-]*$/;
// Quotes are rejected unconditionally: the only legitimate quoted value (`font-family`) is
// normalized to its unquoted form by `unquoteFontFamily` before this ever runs, so a quote that
// reaches here is never trusted to be re-escaped correctly by whatever consumes the output later.
const DANGEROUS_VALUE = /javascript:|vbscript:|data:|expression\s*\(|@import|&#|\\|<|>|["']/i;
// Only a bare class token (`.cls-1`), never an element/id/descendant/pseudo-class selector.
const SIMPLE_CLASS_SELECTOR = /^\.[A-Za-z_][\w-]*$/;

type OrderedNode = Record<string, unknown>;
type StyleDeclaration = [property: string, value: string];
type ClassRule = { classNames: Set<string>; declarations: StyleDeclaration[] };

// The parser runs with processEntities off (no entity expansion at all); decode only
// the five predefined XML entities so the builder's single escaping round-trips them.
function decodeBasicEntities(value: string): string {
  return value
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function decode(bytes: Uint8Array): string {
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new SvgSanitizeError('El SVG no es UTF-8 valido');
  }
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

/** Cheap structural check used to decide whether bytes are an SVG candidate. */
export function looksLikeSvg(bytes: Uint8Array): boolean {
  let text: string;
  try {
    text = decode(bytes.subarray(0, Math.min(bytes.length, 4096)));
  } catch {
    // A truncated multi-byte sequence at the slice boundary is fine; decode the whole thing.
    try {
      text = decode(bytes);
    } catch {
      return false;
    }
  }
  const stripped = text
    .replace(/^\s+/, '')
    .replace(/^<\?xml[^>]*\?>\s*/i, '')
    .replace(/^(?:<!--[\s\S]*?-->\s*)+/, '');
  return /^<svg[\s>]/.test(stripped);
}

function safeLocalUrls(value: string): boolean {
  const urls = value.match(/url\s*\(([^)]*)\)/gi);
  if (!urls) return true;
  return urls.every((u) => {
    const inner = u.replace(/^url\s*\(/i, '').replace(/\)$/, '').trim().replace(/^['"]|['"]$/g, '');
    return inner.startsWith('#');
  });
}

function safeValue(value: string): boolean {
  return value.length <= MAX_ATTR_LENGTH && !DANGEROUS_VALUE.test(value) && safeLocalUrls(value);
}

/**
 * Editors (Illustrator included) quote `font-family` names (`'Arial Black'`): strip matching
 * quotes per comma-separated name instead of rejecting the whole declaration outright, since
 * `DANGEROUS_VALUE` treats any remaining quote as unconditionally unsafe. A name with a
 * mismatched or embedded quote is not "quoted font name" — reject it like anything else.
 */
function unquoteFontFamily(value: string): string | null {
  const names: string[] = [];
  for (const raw of value.split(',')) {
    const name = raw.trim();
    const quote = name[0];
    if ((quote === '"' || quote === "'") && name.length >= 2 && name[name.length - 1] === quote) {
      const inner = name.slice(1, -1);
      if (inner.includes('"') || inner.includes("'") || !inner) return null;
      names.push(inner);
      continue;
    }
    if (!name || name.includes('"') || name.includes("'")) return null;
    names.push(name);
  }
  return names.length > 0 ? names.join(', ') : null;
}

function parseDeclaration(declaration: string): StyleDeclaration | null {
  const separator = declaration.indexOf(':');
  if (separator < 0) return null;
  const property = declaration.slice(0, separator).trim().toLowerCase();
  if (!ALLOWED_STYLE_PROPERTIES.has(property)) return null;
  let propertyValue = declaration.slice(separator + 1).trim();
  if (!propertyValue) return null;
  if (property === 'font-family') {
    const unquoted = unquoteFontFamily(propertyValue);
    if (unquoted === null) return null;
    propertyValue = unquoted;
  }
  return safeValue(propertyValue) ? [property, propertyValue] : null;
}

function sanitizeStyle(value: string): string | null {
  const kept: string[] = [];
  for (const declaration of value.split(';')) {
    const parsed = parseDeclaration(declaration);
    if (parsed) kept.push(`${parsed[0]}:${parsed[1]}`);
  }
  return kept.length > 0 ? kept.join(';') : null;
}

/** Strips `/* … *\/` comments with a single linear scan (no backtracking) before the rule parser sees the text. */
function stripCssComments(css: string): string {
  const parts: string[] = [];
  let i = 0;
  while (i < css.length) {
    if (css[i] === '/' && css[i + 1] === '*') {
      const end = css.indexOf('*/', i + 2);
      if (end < 0) break; // unterminated comment: drop the rest
      i = end + 2;
      continue;
    }
    parts.push(css[i]);
    i++;
  }
  return parts.join('');
}

/**
 * Parses a `<style>` block into `.cls-1`/`.a, .b` rules only: everything else (element/id/descendant
 * selectors, pseudo-classes, `@`-rules) is discarded, subtree included. One linear scan tracking brace
 * depth — no regex over the whole text, so there is no backtracking to exploit.
 */
function parseClassStyleRules(styleText: string): ClassRule[] {
  const rules: ClassRule[] = [];
  const css = stripCssComments(styleText);
  const declarationCounter = { count: 0 };
  let ruleCount = 0;
  let i = 0;
  let selectorStart = 0;
  while (i < css.length) {
    if (css[i] !== '{') {
      i++;
      continue;
    }
    const selectorText = css.slice(selectorStart, i).trim();
    let depth = 1;
    let j = i + 1;
    while (j < css.length && depth > 0) {
      if (css[j] === '{') depth++;
      else if (css[j] === '}') depth--;
      j++;
    }
    const bodyText = css.slice(i + 1, depth === 0 ? j - 1 : j);

    if (selectorText) {
      if (++ruleCount > MAX_STYLE_RULES) throw new SvgSanitizeError('El <style> excede la cantidad maxima de reglas');
      if (!selectorText.startsWith('@')) {
        const selectors = selectorText.split(',').map((s) => s.trim()).filter(Boolean);
        const simple = selectors.length > 0 && selectors.every((s) => SIMPLE_CLASS_SELECTOR.test(s));
        if (simple) {
          const declarations: StyleDeclaration[] = [];
          for (const part of bodyText.split(';')) {
            if (++declarationCounter.count > MAX_STYLE_DECLARATIONS) {
              throw new SvgSanitizeError('El <style> excede la cantidad maxima de declaraciones');
            }
            const parsed = parseDeclaration(part);
            if (parsed) declarations.push(parsed);
          }
          rules.push({ classNames: new Set(selectors.map((s) => s.slice(1))), declarations });
        }
      }
    }
    i = j;
    selectorStart = i;
  }
  return rules;
}

/** Recursively collects the text of every `<style>` element in the raw (pre-sanitization) tree. */
function collectStyleText(nodes: unknown, depth: number, counter: { nodes: number }, parts: string[], totalLength: { value: number }): void {
  if (!Array.isArray(nodes)) return;
  if (depth > MAX_DEPTH) throw new SvgSanitizeError('El SVG excede la profundidad maxima permitida');

  for (const node of nodes as OrderedNode[]) {
    if (++counter.nodes > MAX_NODES) throw new SvgSanitizeError('El SVG excede la cantidad maxima de nodos');
    if ('#text' in node) continue;

    const tag = Object.keys(node).find((key) => key !== ':@');
    if (!tag) continue;

    if (tag === 'style') {
      for (const child of (Array.isArray(node[tag]) ? node[tag] : []) as OrderedNode[]) {
        if (!('#text' in child)) continue;
        const text = decodeBasicEntities(String(child['#text']));
        totalLength.value += text.length;
        if (totalLength.value > MAX_STYLE_TEXT_LENGTH) throw new SvgSanitizeError('El <style> excede el tamano maximo permitido');
        parts.push(text);
      }
      continue;
    }
    collectStyleText(node[tag], depth + 1, counter, parts, totalLength);
  }
}

function resolveClassDeclarations(classAttr: string, classRules: ClassRule[]): Map<string, string> {
  const resolved = new Map<string, string>();
  const classNames = classAttr.split(/\s+/).filter(Boolean);
  if (classNames.length === 0 || classRules.length === 0) return resolved;

  for (const rule of classRules) {
    if (!classNames.some((name) => rule.classNames.has(name))) continue;
    for (const [property, propertyValue] of rule.declarations) resolved.set(property, propertyValue);
  }
  return resolved;
}

function sanitizeAttributes(
  tag: string,
  attributes: Record<string, unknown> | undefined,
  isRoot: boolean,
  classRules: ClassRule[],
) {
  const result: Record<string, string> = {};
  let classAttr: string | null = null;
  for (const [rawName, rawValue] of Object.entries(attributes ?? {})) {
    const name = rawName.replace(/^@_/, '');
    const value = decodeBasicEntities(String(rawValue));

    if (name === 'xmlns') continue; // re-added on the root below
    if (name === 'xmlns:xlink') {
      if (isRoot && value === XLINK_NS) result[name] = value;
      continue;
    }
    if (name === 'class') {
      // Resolved below into `style`; `class` itself never survives either way. Same length
      // check as every other attribute before it drives any further work.
      if (value.length <= MAX_ATTR_LENGTH) classAttr = value;
      continue;
    }
    if (name === 'style') {
      const style = sanitizeStyle(value);
      if (style) result.style = style;
      continue;
    }
    if (name === 'href' || name === 'xlink:href') {
      if (HREF_ELEMENTS.has(tag) && value.startsWith('#') && ID_PATTERN.test(value.slice(1))) result[name] = value;
      continue;
    }
    if (name === 'id') {
      if (ID_PATTERN.test(value)) result.id = value;
      continue;
    }
    if (ALLOWED_ATTRIBUTES.has(name) && safeValue(value)) result[name] = value;
  }

  if (classAttr) {
    const classDeclarations = resolveClassDeclarations(classAttr, classRules);
    if (classDeclarations.size > 0) {
      const existingStyleProperties = new Set(
        (result.style ?? '').split(';').filter(Boolean).map((d) => d.slice(0, d.indexOf(':')).trim()),
      );
      const extra: string[] = [];
      for (const [property, propertyValue] of classDeclarations) {
        if (existingStyleProperties.has(property)) continue; // inline style="…" wins
        if (property in result) continue; // an existing presentation attribute wins
        extra.push(`${property}:${propertyValue}`);
      }
      if (extra.length > 0) result.style = result.style ? `${result.style};${extra.join(';')}` : extra.join(';');
    }
  }

  return result;
}

function sanitizeNodes(
  nodes: unknown,
  depth: number,
  counter: { nodes: number },
  parentTag: string,
  classRules: ClassRule[],
): OrderedNode[] {
  if (!Array.isArray(nodes)) return [];
  if (depth > MAX_DEPTH) throw new SvgSanitizeError('El SVG excede la profundidad maxima permitida');

  const out: OrderedNode[] = [];
  for (const node of nodes as OrderedNode[]) {
    if (++counter.nodes > MAX_NODES) throw new SvgSanitizeError('El SVG excede la cantidad maxima de nodos');

    if ('#text' in node) {
      if (TEXT_ELEMENTS.has(parentTag)) out.push({ '#text': decodeBasicEntities(String(node['#text'])) });
      continue;
    }

    const tag = Object.keys(node).find((key) => key !== ':@');
    if (!tag || !ALLOWED_ELEMENTS.has(tag)) continue; // drops the element and its whole subtree

    out.push({
      [tag]: sanitizeNodes(node[tag], depth + 1, counter, tag, classRules),
      ':@': Object.fromEntries(
        Object.entries(sanitizeAttributes(tag, node[':@'] as Record<string, unknown> | undefined, false, classRules)).map(
          ([k, v]) => [`@_${k}`, v],
        ),
      ),
    });
  }
  return out;
}

export function sanitizeSvg(bytes: Uint8Array): Uint8Array {
  const source = decode(bytes);
  if (/<!DOCTYPE|<!ENTITY/i.test(source)) {
    throw new SvgSanitizeError('El SVG no puede declarar DTD ni entidades');
  }

  const parser = new XMLParser({
    preserveOrder: true,
    ignoreAttributes: false,
    attributeNamePrefix: '@_',
    allowBooleanAttributes: false,
    processEntities: false,
    ignoreDeclaration: true,
    ignorePiTags: true,
    parseAttributeValue: false,
    parseTagValue: false,
    trimValues: true,
  });

  let tree: OrderedNode[];
  try {
    tree = parser.parse(source) as OrderedNode[];
  } catch {
    throw new SvgSanitizeError('El SVG no es un XML valido');
  }

  const root = tree.find((node) => Object.keys(node).some((key) => key !== ':@' && key !== '#text'));
  if (!root || !('svg' in root)) throw new SvgSanitizeError('El archivo no tiene un elemento raiz <svg>');

  const styleTextParts: string[] = [];
  collectStyleText(root.svg, 1, { nodes: 0 }, styleTextParts, { value: 0 });
  const classRules = parseClassStyleRules(styleTextParts.join(''));

  const counter = { nodes: 0 };
  const rootAttributes = sanitizeAttributes('svg', root[':@'] as Record<string, unknown> | undefined, true, classRules);
  const cleanRoot: OrderedNode = {
    svg: sanitizeNodes(root.svg, 1, counter, 'svg', classRules),
    ':@': Object.fromEntries(
      Object.entries({ xmlns: SVG_NS, ...rootAttributes }).map(([k, v]) => [`@_${k}`, v]),
    ),
  };

  const builder = new XMLBuilder({
    preserveOrder: true,
    ignoreAttributes: false,
    attributeNamePrefix: '@_',
    format: false,
    suppressEmptyNode: true,
    processEntities: true,
  });
  const output = builder.build([cleanRoot]) as string;
  if (!output.startsWith('<svg')) throw new SvgSanitizeError('No se pudo serializar el SVG saneado');
  return new TextEncoder().encode(output);
}
