// SPDX-License-Identifier: GPL-3.0-or-later
// A production-build guard, not a runtime performance benchmark. Keep generous
// headroom for legitimate UI changes while preventing the all-icon import
// regression (1,762 initial preload requests / 4,290,523 bytes before Fix2).
import fs from 'node:fs';
import path from 'node:path';

const dist = path.resolve(process.argv[2] || 'dist');
const html = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
const names = [...html.matchAll(/<link\b[^>]*\brel="modulepreload"[^>]*\bhref="([^"]+)"/g)]
  .map(match => match[1]);
const unique = new Set(names);
if (names.length === 0 || names.length !== unique.size) {
  throw new Error('Expected nonempty unique Vite modulepreload assets');
}

let bytes = 0;
for (const name of names) {
  // Only bundled local JavaScript assets; never query external URLs.
  if (!/^\/?(?:\.\/)?assets\/[A-Za-z0-9._-]+\.js$/.test(name)) {
    throw new Error('Unexpected startup module asset');
  }
  const file = path.join(dist, name.replace(/^\//, ''));
  const metadata = fs.lstatSync(file);
  if (!metadata.isFile() || metadata.isSymbolicLink()) {
    throw new Error('Startup module asset must be an ordinary file');
  }
  bytes += metadata.size;
}

const limits = { preloadCount: 300, preloadBytes: 3800000 };
console.log(JSON.stringify({
  preloadCount: names.length, preloadBytes: bytes, htmlBytes: Buffer.byteLength(html), limits,
}));
if (names.length > limits.preloadCount || bytes > limits.preloadBytes) {
  throw new Error('Startup asset budget regression: inspect eager imports and preserve lazy icon loading.');
}
