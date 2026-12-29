'use strict';

/**
 * Unit tests for the encrypted tab snapshot manager.
 *
 * Covers the container field round-trip (regression: snapshots stored
 * `containerId` while the UI sends/reads `container`, silently dropping
 * container assignments on restore), legacy normalisation, rekey and clear.
 */

const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { createSnapshotManager } = require('../src/main/privacy/tab-snapshot');
const { encryptJson, generateKey } = require('../src/main/profiles/encryption');

let dir;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ram-snap-test-'));
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

test('container field round-trips through write/read', async () => {
  const key = generateKey();
  const mgr = createSnapshotManager(dir, key);

  await mgr.writeDirect([
    { url: 'https://a.example', title: 'A', pinned: false, container: 'work' },
    { url: 'https://b.example', title: 'B', pinned: true, container: 'finance' },
    { url: 'https://c.example', title: 'C', pinned: false } // no container
  ], 1);

  const snap = await mgr.read();
  assert.ok(snap);
  assert.equal(snap.activeIndex, 1);
  assert.equal(snap.tabs[0].container, 'work');
  assert.equal(snap.tabs[1].container, 'finance');
  assert.equal(snap.tabs[1].pinned, true);
  assert.equal(snap.tabs[2].container, 'default');
});

test('legacy containerId snapshots are normalised to container on read', async () => {
  const key = generateKey();
  // Simulate an old snapshot written before the field rename
  const legacy = {
    version: 1,
    capturedAt: Date.now(),
    activeIndex: 0,
    tabs: [{ url: 'https://old.example', title: 'Old', pinned: false, containerId: 'social' }]
  };
  fs.writeFileSync(path.join(dir, 'tab-snapshot.enc'), encryptJson(legacy, key));

  const mgr = createSnapshotManager(dir, key);
  const snap = await mgr.read();
  assert.ok(snap);
  assert.equal(snap.tabs[0].container, 'social');
});

test('rekey preserves the snapshot under the new key', async () => {
  const oldKey = generateKey();
  const newKey = generateKey();

  const mgr = createSnapshotManager(dir, oldKey);
  await mgr.writeDirect([{ url: 'https://keep.example', title: 'Keep', container: 'research' }]);

  await mgr.rekey(oldKey, newKey);

  // A fresh manager with the new key (as pin:set creates) must read it
  const after = createSnapshotManager(dir, newKey);
  const snap = await after.read();
  assert.ok(snap);
  assert.equal(snap.tabs[0].url, 'https://keep.example');
  assert.equal(snap.tabs[0].container, 'research');

  // The old key must no longer decrypt it
  const stale = createSnapshotManager(dir, oldKey);
  assert.deepEqual(await stale.read(), {unavailable:true});
});

test('rekey with a wrong old key clears the snapshot instead of leaving an undecryptable blob', async () => {
  const realKey = generateKey();
  const wrongKey = generateKey();
  const newKey = generateKey();

  const mgr = createSnapshotManager(dir, realKey);
  await mgr.writeDirect([{ url: 'https://x.example', title: 'X' }]);

  const rekeyer = createSnapshotManager(dir, wrongKey);
  await rekeyer.rekey(wrongKey, newKey);

  assert.equal(fs.existsSync(path.join(dir, 'tab-snapshot.enc')), false);
});

test('clear removes the snapshot file', async () => {
  const key = generateKey();
  const mgr = createSnapshotManager(dir, key);
  await mgr.writeDirect([{ url: 'https://z.example', title: 'Z' }]);
  assert.equal(fs.existsSync(path.join(dir, 'tab-snapshot.enc')), true);

  await mgr.clear();
  assert.equal(fs.existsSync(path.join(dir, 'tab-snapshot.enc')), false);
  assert.equal(await mgr.read(), null);
});

test('normal quit flushes the most recent queued snapshot and a wipe discards it',async()=>{
  const snapshot = createSnapshotManager(dir, generateKey());
  snapshot.write([{url:'https://first.example/'}]);
  snapshot.write([{url:'https://last.example/'}]);
  await snapshot.flush();
  assert.equal((await snapshot.read()).tabs[0].url, 'https://last.example/');
  snapshot.write([{url:'https://pending.example/'}]);
  await snapshot.clear();
  await snapshot.flush();
  assert.equal(await snapshot.read(),null);
});

test('an unreadable snapshot cannot be overwritten by startup or a delayed tab save', async()=>{
  const manager=createSnapshotManager(dir,generateKey());
  const file=path.join(dir,'tab-snapshot.enc');
  fs.writeFileSync(file,'unreadable test data');
  assert.deepEqual(await manager.read(),{unavailable:true});
  manager.write([{url:''}]);
  await manager.flush();
  assert.equal(fs.readFileSync(file,'utf8'),'unreadable test data');
  await manager.clear();
  manager.write([{url:'https://after-reset.example/'}]);
  await manager.flush();
  assert.equal((await manager.read()).tabs[0].url,'https://after-reset.example/');
});

test('PIN rotation serializes in-flight saves and keeps the newest container list',async()=>{
  const key=generateKey(), next=generateKey();
  const manager=createSnapshotManager(dir,key);
  await manager.writeDirect([{url:'https://first.example/'}]);
  const original=manager.writeDirect.bind(manager);
  let resume;
  const gate=new Promise(resolve=>{resume=resolve;});
  manager.writeDirect=async(...args)=>{await gate;return original(...args);};
  manager.write([{url:'https://second.example/',container:'work'}]);
  const saving=manager.flush();
  const rotating=manager.rekey(key,next);
  manager.write([{url:'https://last.example/',container:'social'}]);
  const last=manager.flush();
  resume();
  await Promise.all([saving,rotating,last]);
  const restored=await createSnapshotManager(dir,next).read();
  assert.equal(restored.tabs[0].url,'https://last.example/');
  assert.equal(restored.tabs[0].container,'social');
});

test('encrypted restore preserves detached groups, active tabs and return windows without duplicate URLs',async()=>{
  const {packLayout,unpackLayout}=require('../src/main/tab-transfer');
  const {distribute}=require('../src/main/privacy/discord-workspace');
  const key=generateKey(), manager=createSnapshotManager(dir,key);
  const bounds={x:110,y:170,width:720,height:540};
  const win={isDestroyed:()=>false,getNormalBounds:()=>bounds};
  const sample=n=>({url:'https://test.invalid/'+n,container:'work'+n,tabId:'ephemeral-'+n});
  const windows=new Map([
    [4,{win,part:0}],
    [9,{win,extraNumber:2,returnTo:4,saved:{tabs:[sample(3),sample(4)],activeIndex:1}}],
    [12,{win,extraNumber:3,returnTo:9,saved:{tabs:[sample(5)],activeIndex:0}}]
  ]);
  const {tabs,activeIndex,detached}=packLayout([{tabs:[sample(2)],activeIndex:0}],windows);
  manager.write(tabs,activeIndex,detached);
  await manager.flush();
  const stored=await createSnapshotManager(dir,key).read();
  assert.equal(JSON.stringify(stored).includes('ephemeral'),false);
  assert.equal(stored.tabs.length,4);
  const layout=unpackLayout(stored);
  assert.equal(distribute(layout.base,true)[1].tabs.length,1);
  assert.deepEqual(layout.detached.map(w=>w.from),[1,2]);
  assert.deepEqual(layout.detached[0].bounds,bounds);
  assert.equal(layout.detached[0].saved.activeIndex,1);
  assert.deepEqual(layout.detached.flatMap(w=>w.saved.tabs.map(t=>t.container)),['work3','work4','work5']);
  // A damaged layout must never hide an otherwise readable account slot.
  stored.detached[0].count=999;
  assert.equal(unpackLayout(stored).base.tabs.length,4);
  assert.equal(unpackLayout(stored).detached.length,0);
  await manager.clear();
  assert.equal(await manager.read(),null);
});
