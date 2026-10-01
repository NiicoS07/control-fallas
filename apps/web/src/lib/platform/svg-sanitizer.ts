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
const DANGEROUS_VALUE = /javascript:|vbscript:|data:|expression\s*\(|@import|&#|\\|<|>/i;

type OrderedNode = Record<string, unknown>;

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

function sanitizeStyle(value: string): string | null {
  const kept: string[] = [];
  for (const declaration of value.split(';')) {
    const separator = declaration.indexOf(':');
    if (separator < 0) continue;
    const property = declaration.slice(0, separator).trim().toLowerCase();
    const propertyValue = declaration.slice(separator + 1).trim();
    if (ALLOWED_STYLE_PROPERTIES.has(property) && propertyValue && safeValue(propertyValue)) {
      kept.push(`${property}:${propertyValue}`);
    }
  }
  return kept.length > 0 ? kept.join(';') : null;
}

function sanitizeAttributes(tag: string, attributes: Record<string, unknown> | undefined, isRoot: boolean) {
  const result: Record<string, string> = {};
  for (const [rawName, rawValue] of Object.entries(attributes ?? {})) {
    const name = rawName.replace(/^@_/, '');
    const value = decodeBasicEntities(String(rawValue));

    if (name === 'xmlns') continue; // re-added on the root below
    if (name === 'xmlns:xlink') {
      if (isRoot && value === XLINK_NS) result[name] = value;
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
  return result;
}

function sanitizeNodes(nodes: unknown, depth: number, counter: { nodes: number }, parentTag: string): OrderedNode[] {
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
      [tag]: sanitizeNodes(node[tag], depth + 1, counter, tag),
      ':@': Object.fromEntries(
        Object.entries(sanitizeAttributes(tag, node[':@'] as Record<string, unknown> | undefined, false)).map(([k, v]) => [`@_${k}`, v]),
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

  const counter = { nodes: 0 };
  const rootAttributes = sanitizeAttributes('svg', root[':@'] as Record<string, unknown> | undefined, true);
  const cleanRoot: OrderedNode = {
    svg: sanitizeNodes(root.svg, 1, counter, 'svg'),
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
