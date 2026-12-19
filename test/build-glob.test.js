'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {promisify} = require('node:util');
const {createRequire} = require('node:module');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

test('builder glob adapter handles callbacks, sync and asar packaging',async t=>{
  const glob = createRequire(require.resolve('rimraf'))('glob');
  const root = await fs.mkdtemp(path.join(os.tmpdir(),'ram-build-'));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const dir = path.join(root,'app');
  await fs.mkdir(dir);
  await fs.writeFile(path.join(dir,'shell.js'),'');
  assert.equal(glob.hasMagic('*.js'),true);
  assert.deepEqual(glob.sync('*.js',{cwd:dir}),['shell.js']);
  assert.deepEqual(await promisify(glob)('*.js',{cwd:dir}),['shell.js']);
  const asar = require('@electron/asar');
  const output = path.join(root,'code.asar');
  await asar.createPackage(dir,output);
  assert.ok(asar.listPackage(output).includes(path.sep+'shell.js'));
});
