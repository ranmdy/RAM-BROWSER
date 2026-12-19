'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { randomUUID } = require('node:crypto');
const keychain = require('./mock-keychain');
const manager = require('../src/main/profiles/manager');
const { setPin, verifyPin } = require('../src/main/profiles/pin');
const { createPinGuard } = require('../src/main/profiles/pin-guard');

async function scratch(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ram-secure-'));
  t.after(async () => {
    keychain.available = true;
    await fs.rm(root, { recursive: true, force: true });
  });
  return root;
}

test('legacy profile keys migrate atomically without rotating the profile key', async t => {
  const root = await scratch(t);
  await manager.init(root);
  const file = path.join(root, 'profiles', 'profiles-index.json');
  const index = await manager.loadIndex();
  const p = index.profiles[0];
  const key = await manager.resolveKey(p);
  p.keyBase64 = key.toString('base64');
  p.keySafe = null;
  const original = JSON.stringify(index);
  await fs.writeFile(file, original);
  keychain.available = false;
  await assert.rejects(manager.init(root), { code: 'KEYCHAIN_UNAVAILABLE' });
  assert.equal(await fs.readFile(file,'utf8'), original);
  keychain.available = true;
  await manager.init(root);
  const migrated = await manager.getActiveProfile();
  assert.deepEqual(await manager.resolveKey(migrated), key);
  assert.equal((await manager.readPrefs(p.uuid, key)).name, 'Personal');
  assert.ok(!(await fs.readFile(file, 'utf8')).includes(p.keyBase64));
  keychain.available = false;
  await assert.rejects(manager.resolveKey(migrated), {code:'KEYCHAIN_UNAVAILABLE'});
  await assert.rejects(manager.createProfile({ name:'Fail closed' }), {code:'KEYCHAIN_UNAVAILABLE'});
  assert.equal((await manager.listProfiles()).length, 1);
});

test('keychain loss never downgrades PIN storage or consumes a failed attempt', async t => {
  const root = await scratch(t);
  const uuid = randomUUID();
  const dir = path.join(root, uuid);
  await fs.mkdir(dir);
  const guard = createPinGuard({root, wipe:assert.fail});
  await setPin(dir, '4256');
  keychain.available = false;
  await assert.rejects(setPin(dir, '8765'), {code:'KEYCHAIN_UNAVAILABLE'});
  await assert.rejects(guard.check(uuid, () => verifyPin(dir,'4256')), {code:'KEYCHAIN_UNAVAILABLE'});
  assert.deepEqual(await fs.readdir(dir), ['pin.safe']);
  keychain.available = true;
  assert.equal(await verifyPin(dir, '4256'), 'valid');
});

test('legacy PIN record survives interrupted migration and upgrades after a valid PIN', async t => {
  const dir = await scratch(t);
  await setPin(dir, '4256');
  const file = path.join(dir, 'pin.safe');
  const blob = await fs.readFile(file, 'utf8');
  const record = JSON.parse((await keychain.decryptStringAsync(Buffer.from(blob, 'hex'))).result);
  for (const field of ['salt','hash']) await fs.writeFile(path.join(dir,'pin.'+field), Buffer.from(record[field],'hex'));
  await fs.unlink(file);
  keychain.available = false;
  await assert.rejects(verifyPin(dir,'4256'), {code:'KEYCHAIN_UNAVAILABLE'});
  assert.equal((await fs.readdir(dir)).length,2);
  keychain.available = true;
  assert.equal(await verifyPin(dir,'4256'),'valid');
  assert.deepEqual(await fs.readdir(dir),['pin.safe']);
});

test('PIN cooldown survives restart, applies across windows and recovers pending cleanup', async t => {
  const root = await scratch(t);
  const a = randomUUID(), b = randomUUID();
  for (const uuid of [a,b]) await fs.mkdir(path.join(root, uuid));
  let time = 0, checks = 0, wiped = [];
  const options = { root, now: () => time, wipe: async id => { wiped.push(id); } };
  let guard = createPinGuard(options);
  const attempt = () => guard.queue(() => guard.check(a, () => { checks++; return 'invalid'; }));
  await guard.setLimit(3);
  assert.deepEqual((await Promise.all([attempt(), attempt()])).map(x=>x.result), ['invalid-pin','locked']);
  assert.equal(checks,1);
  guard = createPinGuard(options);
  assert.equal(await guard.limit(),3);
  assert.equal((await attempt()).result,'locked');
  assert.equal((await guard.check(b, () => 'valid')).result,'valid');
  time += 60000;
  assert.equal((await attempt()).result,'invalid-pin');
  time += 120000;
  guard = createPinGuard({...options, wipe:async()=>{throw Error('Interrupted');}});
  await assert.rejects(attempt(),/Interrupted/);
  guard = createPinGuard(options);
  await guard.recover(a);
  await guard.recover(a);
  assert.deepEqual(wiped,[a]);
  assert.equal((await attempt()).result,'invalid-pin');
  time += 60000;
  assert.equal((await guard.check(a, () => 'decoy')).result,'decoy');
  assert.equal((await guard.recover(a)).count,0);
});
