#!/usr/bin/env node
'use strict';

// Rebuild all packaging assets from the same vector used in About.
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const source = path.join(root, 'src/assets/ram-logo.svg');
const icons = path.join(root, 'build/icons');
const iconset = path.join(root, 'build/icon.iconset');
fs.mkdirSync(iconset, {recursive:true});
const png = n => path.join(icons, n+'x'+n+'.png');
for (const size of [16,32,48,64,128,256,512,1024]) {
  execFileSync('rsvg-convert', ['-w', String(size), '-h', String(size), '-o', png(size), source]);
}
fs.copyFileSync(png(512), path.join(icons,'icon.png'));
fs.copyFileSync(png(256), path.join(root,'src/assets/ram.png'));
fs.copyFileSync(png(64), path.join(root,'docs/assets/favicon.png'));
for (const n of [16,32,128,256,512]) {
  for (const scale of [1,2]) {
    const name = 'icon_'+n+'x'+n+(scale === 2 ? '@2x' : '')+'.png';
    fs.copyFileSync(png(n*scale),path.join(iconset,name));
  }
}
execFileSync('iconutil',['-c','icns','-o',path.join(root,'build/icon.icns'),iconset]);
