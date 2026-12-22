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
const read=file=>fs.readFileSync(path.join(root,file),'utf8');
const sources=['src','scripts','test'].flatMap(folder=>fs.readdirSync(path.join(root,folder),{recursive:true})
  .filter(file=>file.endsWith('.js')).map(file=>path.join(folder,file)));
for (const file of sources) new Script(read(file).replace(/^#![^\n]*/,''),{filename:file});
const ui=[...shell.matchAll(/<script src="([^"]+)"/g)].map(m=>read(m[1])).join('\n');
for (const [,id] of ui.matchAll(/(?:\$\(['"]#|getElementById\(['"])([\w-]+)['"]\)/g))
  assert.ok(ids.has(id),'Missing shell control '+id);
const main=read('src/main/index.js'),preload=read('src/main/preload.js');
let channels=0;
for (const [method,listener] of [['invoke','(?:handle|handleAuth)'],['send','listen']]) {
  const routes=(src,re)=>new Set(Array.from(src.matchAll(re),match=>match[1]));
  const exposed=routes(preload,new RegExp('ipcRenderer\\.'+method+"\\('([^']+)'","g"));
  const handled=routes(main,new RegExp('^'+listener+"\\('([^']+)'","gm"));
  assert.deepEqual(exposed,handled,'Mismatch between '+method+' and '+listener);
  channels+=exposed.size;
}
console.log('Checked '+sources.length+' JavaScript files, '+assets.size+' shell resources, '+ids.size+' control IDs and '+channels+' IPC channels.');
