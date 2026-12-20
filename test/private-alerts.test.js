'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createPrivateAlerts, discordDetails } = require('../src/main/privacy/private-alerts');
const { EventEmitter } = require('node:events');

test('silent Discord requests never specify a native sound, including redacted alerts',()=>{
  const items = [];
  class Notification extends EventEmitter {
    static isSupported() { return true; }
    constructor(options) { super(); items.push(options); }
    show() {}
  }
  const alerts = createPrivateAlerts({Notification,platform:'darwin'});
  alerts.show({silent:true});
  alerts.show({silent:true,details:discordDetails({title:'Sender',body:'Private text'},'Discord')});
  alerts.show({style:{tone:'nova'}});
  for (const item of items.slice(0,2)) {
    assert.equal(item.silent,true);
    assert.equal('sound' in item,false);
    assert.equal(item.body,'You have a new notification.');
  }
  assert.equal(items[2].silent,false);
  assert.equal(items[2].sound,'RamNova.wav');
});

test('server and channel context comes from Discord’s notification, never the active tab',()=>{
  const request = {title:'Alex (#lobby, Guild)',body:'Hello'};
  assert.deepEqual(discordDetails(request,'Discord | #elsewhere'),{
    heading:request.title,detail:'Hello',total:''
  });
});

test('unlocked cards honor capped counts and never infer the sender from a channel title',()=>{
  assert.deepEqual(discordDetails(null,'(99+) Discord | Unrelated channel'),{
    heading:'99+ unread',detail:'',total:'99+ unread'
  });
  assert.equal(discordDetails(null,'Discord | (9) Unrelated channel'),null);
  assert.equal(discordDetails(null,'(8) Another site'),null);
  const preview = discordDetails({title:'Alex\n\u202e H',body:'A'.repeat(200)},'Discord | Friends');
  assert.equal(preview.heading,'Alex H');
  assert.equal(preview.detail.length,180);
  assert.ok(preview.detail.endsWith('…'));
});
