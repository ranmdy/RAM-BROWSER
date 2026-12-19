'use strict';

// electron-builder's asar and rimraf versions require the glob 7 callback
// interface. Keep those call signatures while using the patched matcher.
const modern = require('glob-modern');
const { callbackify } = require('node:util');
const glob = callbackify(modern.glob);
module.exports = Object.assign(glob, { glob, sync:modern.globSync, hasMagic:modern.hasMagic });
