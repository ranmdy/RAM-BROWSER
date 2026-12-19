'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { Script } = require('node:vm');

const root = path.join(__dirname, '..');
const shell = fs.readFileSync(path.join(root, 'phantom-browser-ui.html'), 'utf8');
const assets = new Set([
  require('../package.json').main,
  'src/main/preload.js',
  'src/main/tab-preload.js',
  'src/shared/link-sanitiser.js',
  'src/main/privacy/request-policy.js'
]);

for (const [, file] of shell.matchAll(/<(?:script|link|img)\b[^>]*?\s(?:src|href)="([^"]+)"/gi)) {
  assets.add(file);
}
for (const file of assets) {
  const filename = path.join(root, file);
  assert.ok(fs.existsSync(filename), 'Missing browser file ' + file);
  if (file.endsWith('.js')) new Script(fs.readFileSync(filename, 'utf8'), { filename });
}

const ids = new Set();
for (const [, id] of shell.matchAll(/\sid="([^"]+)"/g)) {
  assert.ok(!ids.has(id), 'Duplicate browser control ID ' + id);
  ids.add(id);
}
console.log('Checked ' + assets.size + ' browser files and ' + ids.size + ' control IDs.');
