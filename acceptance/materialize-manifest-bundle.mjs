#!/usr/bin/env node
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';

const sourceArg = process.argv.find((value) => value.startsWith('--source-root='));
const outputArg = process.argv.find((value) => value.startsWith('--output-root='));
if (!sourceArg || !outputArg) throw new Error('USAGE: materialize-manifest-bundle --source-root=<path> --output-root=<path>');
const sourceRoot = resolve(sourceArg.slice('--source-root='.length));
const outputRoot = resolve(outputArg.slice('--output-root='.length));
const files = [
  'manifest-v1.json', 'manifest-schema-v1.json', 'fixture-schema-v1.json', 'seed-fixture-v1.json',
  'operation-fixtures-v1.json', 'evidence-schema-v1.json', 'semantic-validator-v1.json',
  'semantic-validator-schema-v1.json',
];

await mkdir(outputRoot, { recursive: true });
const hashes = {};
for (const file of files) {
  const source = resolve(sourceRoot, file);
  const bytes = await readFile(source);
  await copyFile(source, resolve(outputRoot, file));
  hashes[file] = createHash('sha256').update(bytes).digest('hex');
}
await writeFile(resolve(outputRoot, 'bundle-lock.json'), `${JSON.stringify({ schemaVersion: 1, files: hashes }, null, 2)}\n`);
process.stdout.write(`${JSON.stringify({ status: 'materialized', outputRoot, files: hashes })}\n`);
