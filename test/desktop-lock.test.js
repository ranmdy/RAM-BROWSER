'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const {createDesktopLock}=require('../src/main/privacy/desktop-lock');

function fixture(t) {
  t.mock.timers.enable({apis:['setTimeout']});
  const monitor=new EventEmitter();
  const changes=[];
  let queries=0;
  monitor.state='active';
  monitor.getSystemIdleState=()=>{queries++;return monitor.state;};
  const desktop=createDesktopLock(monitor,'darwin');
  desktop.watch(isLocked=>changes.push(isLocked));
  return {monitor,desktop,changes,queries:()=>queries,tick:ms=>t.mock.timers.tick(ms)};
}

test('delayed Mac unlock recovers once, even after repeated hidden workspace reads',t=>{
  const {monitor,desktop,changes,queries,tick}=fixture(t);
  monitor.emit('lock-screen');
  monitor.state='locked';
  monitor.emit('unlock-screen');
  for (let i=0;i<20;i++) assert.equal(desktop.locked(),true);
  const before=queries();
  tick(150);
  assert.equal(queries(),before+1);
  monitor.state='unknown';
  tick(300);
  assert.ok(changes.every(Boolean));
  monitor.state='idle';
  tick(600);
  assert.equal(desktop.locked(),false);
  const end=queries();
  tick(60000);
  assert.equal(queries(),end);
  assert.deepEqual(changes.filter(v=>!v),[false]);
});

test('a fresh lock cancels wake recovery until both the screen and the display are ready',t=>{
  const {monitor,changes,queries,tick}=fixture(t);
  monitor.state='locked';
  monitor.emit('unlock-screen');
  monitor.emit('lock-screen');
  monitor.state='active';
  monitor.emit('ram-display-sleep',true);
  monitor.emit('unlock-screen');
  const before=queries();
  tick(60000);
  assert.equal(queries(),before);
  assert.ok(changes.every(Boolean));
  monitor.emit('ram-display-sleep',false);
  assert.equal(changes.at(-1),false);
  monitor.emit('lock-screen');
  monitor.emit('ram-display-sleep',true);
  monitor.emit('ram-display-sleep',false);
  tick(60000);
  assert.equal(changes.at(-1),true);
});

test('system resume waits for Mac status and respects a subsequent suspend',t=>{
  const {monitor,desktop,changes,tick}=fixture(t);
  monitor.emit('suspend');
  assert.equal(desktop.locked(),true);
  monitor.state='locked';
  monitor.emit('resume');
  tick(150);
  monitor.emit('suspend');
  monitor.state='active';
  tick(60000);
  assert.ok(changes.every(Boolean));
  monitor.emit('resume');
  assert.equal(changes.at(-1),false);
  monitor.state='locked';
  assert.equal(desktop.locked(),true);
  monitor.state='active';
  tick(150);
  assert.equal(changes.filter(v=>!v).length,2);
});
