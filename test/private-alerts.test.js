'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createDiscordTracker } = require('../src/main/privacy/private-alerts');

test('Discord badges ignore existing unread items, renamed channels, decreases and invalid counts',()=>{
  const tracker = createDiscordTracker();
  assert.equal(tracker.titleChanged('(7) Discord | Friends'),false);
  assert.equal(tracker.titleChanged('(7) Discord | (89) different channel'),false);
  assert.equal(tracker.titleChanged('(99) Fake'),false);
  assert.equal(tracker.titleChanged('(6) Discord | Friends'),false);
  assert.equal(tracker.titleChanged('(7) Discord | Friends'),true);
  assert.equal(tracker.titleChanged('Discord | (33) channel'),false);
  assert.equal(tracker.titleChanged('(1) Discord | Friends'),true);
});

test('pair title and notification API events one to one within two seconds in either order',()=>{
  let time=0;
  const tracker = createDiscordTracker(()=>time);
  tracker.baseline('Discord | Friends');
  assert.equal(tracker.pageAlert(),true);
  assert.equal(tracker.titleChanged('(1) Discord'),false);
  assert.equal(tracker.titleChanged('(2) Discord'),true);
  assert.equal(tracker.pageAlert(),false);
  assert.equal(tracker.pageAlert(),true);
  time+=2100;
  assert.equal(tracker.titleChanged('(3) Discord'),true);
  assert.equal(tracker.titleChanged('(4) Discord'),true);
});

test('unlocked cards honor capped counts and never infer the sender from a channel title',()=>{
  const {discordDetails} = require('../src/main/privacy/private-alerts');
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

test('clearing a badge does not swallow the next sender preview in a burst',()=>{
  const tracker = createDiscordTracker();
  tracker.baseline('Discord | Friends');
  assert.equal(tracker.titleChanged('(4) Discord | Friends'),true);
  assert.equal(tracker.titleChanged('Discord | Friends'),false);
  assert.equal(tracker.titleChanged('(5) Discord | Friends'),true);
  assert.equal(tracker.pageAlert(),false);
  assert.equal(tracker.pageAlert(),true);
});
