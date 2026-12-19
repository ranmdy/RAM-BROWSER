'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const {createUpdates} = require('../src/main/updates');

test('development and ad hoc builds cannot start automatic update checks',async()=>{
  const app = {isPackaged:false, getVersion:()=> '1.0.0', getPath:()=>os.tmpdir()};
  const updates = createUpdates({app, updater:{checkForUpdates:assert.fail}, notify:assert.fail});
  await updates.init();
  assert.equal((await updates.set(true)).enabled,false);
});

test('eligible release checks only after opt-in and never forces a restart',async t=>{
  const root = await fs.mkdtemp(path.join(os.tmpdir(),'ram-updates-'));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  let url, checks = 0;
  const app = {getVersion:()=> '1.0.0', getPath:()=>root};
  const updater = Object.assign(new EventEmitter(), {
    setFeedURL:options=>{url=options.url;},
    checkForUpdates:()=>{checks++;}, quitAndInstall:assert.fail
  });
  const updates = createUpdates({app,updater,eligible:()=>true,notify:()=>{}});
  await updates.init();
  assert.equal(checks,0);
  assert.equal(url,'https://update.electronjs.org/ranmdy/RAM-BROWSER/darwin-'+process.arch+'/1.0.0');
  await updates.set(true);
  assert.equal(checks,1);
  updater.emit('update-downloaded');
  assert.match(updates.status().message,/Quit normally/);
  await updates.set(false);
  assert.equal((await fs.readFile(path.join(root,'automatic-updates.json'),'utf8')),'false');
});
