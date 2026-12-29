'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const {createMonitor}=require('../src/main/privacy/notification-power');

function fixture() {
  const monitor=new EventEmitter();
  const log=[];
  let report;
  monitor.isOnBatteryPower=()=>monitor.battery;
  const power=createMonitor({monitor,blocker:{
    start:type=>{log.push(type);return 0;},
    stop:id=>{assert.equal(id,0);log.push('stop');}
  },watch:handler=>{report=handler;return ()=>{report=null;};},
  changed:()=>{},screen:()=>{},recover:()=>log.push('recover')});
  const set=(props={})=>power.update({mode:'ac',eligible:true,permitted:true,blocked:false,online:true,...props});
  return {monitor,log,power,set,level:value=>report(false,value)};
}
test('one sleep assertion per profile respects battery, power source, locks and disabled alerts',()=>{
  const {monitor,log,power,set,level}=fixture();
  set({mode:'off'});set({eligible:false});set({permitted:false});
  assert.deepEqual(log,[]);
  set();set();
  assert.deepEqual(log,['prevent-app-suspension']);
  monitor.battery=true;monitor.emit('on-battery');
  assert.equal(power.state().reason,'battery');
  set({mode:'always'});
  assert.equal(power.state().reason,'unknown');
  level(21);
  assert.equal(power.state().active,true);
  level(20);
  assert.equal(power.state().reason,'low');
  monitor.battery=false;monitor.emit('on-ac');
  assert.equal(power.state().active,true);
  set({permitted:false});
  assert.equal(power.state().reason,'locked');
  set({mode:'off'});
  assert.deepEqual(log,Array(3).fill(['prevent-app-suspension','stop']).flat());
});

test('actual sleep releases the assertion, wake rechecks delivery, and offline status is explicit',()=>{
  const {monitor,log,power,set}=fixture();
  set({blocked:true});
  assert.equal(power.state().reason,'blocked');
  set({online:false});
  assert.equal(power.state().reason,'offline');
  monitor.emit('suspend');
  assert.equal(power.state().active,false);
  monitor.emit('resume');
  assert.equal(log.at(-1),'recover');
  assert.equal(set(),true);
  assert.equal(power.state().reason,'active');
  set({eligible:false});
  assert.equal(log.at(-1),'stop');
});
