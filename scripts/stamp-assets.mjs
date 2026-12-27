#!/usr/bin/env node
/**
 * Adds ?v=<content hash> to every /assets/ address in index.html, so browsers can
 * keep images and fonts for a year and still pick up a changed file at once.
 * The deploy workflow runs this on its own copy; index.html in git stays unstamped.
 * Fails if index.html points at a file that does not exist.
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const ADDRESS = /\/assets\/[\w./-]+\.(?:webp|avif|png|jpe?g|svg|gif|woff2?)(?:\?v=[0-9a-f]+)?/g;

export function stamp(html, base = root) {
  const missing = new Set();
  const out = html.replace(ADDRESS, (match) => {
    const address = match.split('?')[0];
    const file = path.join(base, address);
    if (!existsSync(file)) {
      missing.add(address);
      return match;
    }
    return `${address}?v=${createHash('sha256').update(readFileSync(file)).digest('hex').slice(0, 10)}`;
  });
  if (missing.size) throw new Error(`index.html points at missing files:\n${[...missing].join('\n')}`);
  return out;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const file = path.join(root, 'index.html');
  const html = stamp(readFileSync(file, 'utf8'));
  writeFileSync(file, html);
  console.log(`Versioned ${html.match(/\?v=[0-9a-f]{10}/g).length} image and font addresses`);
}
