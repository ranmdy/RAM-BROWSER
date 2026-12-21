'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {preferences,initialTabs,distribute,createInbox}=require('../src/main/privacy/discord-workspace');

test('workspace layout preserves all session identities and additional tabs',()=>{
  const tabs=initialTabs();
  const parts=distribute({tabs,activeIndex:17},true);
  assert.deepEqual(parts.map(p=>p.tabs.length),[5,5,5,5]);
  assert.equal(parts[3].activeIndex,2);
  assert.deepEqual(distribute({tabs:parts.flatMap(p=>p.tabs)},false)[0].tabs,tabs);
  assert.equal(distribute({tabs:[{container:'finance'}]},true)[0].tabs[0].container,'finance');
  assert.ok(distribute(null,true).every(p=>!p.tabs.length));
});

test('tab appearance settings constrain names, local assets and known sessions',()=>{
  const prefs=preferences({split:'false',labels:{
    unknown:{name:'Other'},work:{name:'  Tab\nA\u202e',art:'tide',tone:'../oops'},
    work3:{name:'Q'.repeat(40),art:'../external',tone:'nova'}
  }});
  assert.deepEqual(prefs,{split:false,macHistory:true,labels:{
    work:{name:'Tab A',art:'tide'},work3:{name:'Q'.repeat(24),tone:'nova'}
  }});
  assert.equal(preferences({macHistory:false}).macHistory,false);
});

test('inbox bounds history, preserves duplicate events and clears click targets',()=>{
  const inbox=createInbox();
  let selected=0;
  for (let i=0;i<110;i++) inbox.add({heading:'Same message'},()=>{selected=i;return true;});
  assert.equal(inbox.unread(),100);
  assert.equal(inbox.open(1),false);
  assert.equal(inbox.open(109),true);
  assert.equal(selected,108);
  assert.equal(inbox.unread(),99);
  assert.equal(inbox.list()[1].unread,false);
  assert.equal(inbox.list()[0].open,undefined);
  inbox.read();
  assert.equal(inbox.unread(),0);
  inbox.clear();
  assert.equal(inbox.open(109),false);
  assert.equal(inbox.list().length,0);
});
