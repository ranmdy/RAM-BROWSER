'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {randomUUID} = require('node:crypto');
const {policyFor,partitionsFor,HOUR} = require('../src/main/privacy/session-policy');

test('legacy and malformed metadata never opt in to persistent storage',()=>{
  for (const enabled of [undefined,false,'true',1]) {
    const policy = policyFor({rememberSignIns:enabled,savedWipeOnQuit:true});
    assert.deepEqual(policy,{remember:false,interval:24*HOUR,wipeOnQuit:false});
  }
  assert.equal(policyFor({},{wipeIntervalMs:HOUR}).interval,HOUR);
});
test('saved profiles have independent cleanup defaults, including at locked startup',()=>{
  assert.deepEqual(policyFor({rememberSignIns:true},{wipeIntervalMs:HOUR}),
    {remember:true,interval:0,wipeOnQuit:false});
  assert.deepEqual(policyFor({rememberSignIns:true,savedWipeMs:6*HOUR,savedWipeOnQuit:true}),
    {remember:true,interval:6*HOUR,wipeOnQuit:true});
});
test('profile partition identities are disjoint, stable and independent of display name',()=>{
  const id = randomUUID();
  const names = [...partitionsFor(id,true).values()];
  assert.equal(new Set(names).size,5);
  assert.deepEqual(names,[...partitionsFor(id,true).values()]);
  assert.ok(names.every(name=>name.startsWith('persist:')));
  assert.ok([...partitionsFor(id,false).values()].every(name=>!name.startsWith('persist:')));
  assert.ok([...partitionsFor(randomUUID(),true).values()].every(name=>!names.includes(name)));
  assert.throws(()=>partitionsFor('../another',true));
});
