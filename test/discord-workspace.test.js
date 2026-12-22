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

test('tab badges stay local to the originating view, separate from history',()=>{
  const inbox=createInbox();
  const a={},b={};
  const first=new Map([['tab-1',a]]);
  const second=new Map([['tab-1',b]]);
  inbox.add({},()=>true,a);
  inbox.add({},()=>true,a);
  const other=inbox.add({},()=>true,b);
  inbox.add({},()=>true);
  assert.deepEqual(inbox.badges(first),{'tab-1':2});
  assert.deepEqual(inbox.badges(second),{'tab-1':1});
  assert.deepEqual(inbox.badges(new Map([['tab-1',{}]])),{});
  assert.ok(inbox.list().every(item=>!('badgeTarget' in item)));
  inbox.seen(a);
  assert.deepEqual(inbox.badges(first),{});
  assert.equal(inbox.unread(),4);
  assert.deepEqual(inbox.badges(second),{'tab-1':1});
  inbox.open(other.id);
  assert.deepEqual(inbox.badges(second),{});
  inbox.add({},()=>true,b);
  inbox.read();
  assert.deepEqual(inbox.badges(second),{});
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
