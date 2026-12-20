'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const {generateKey} = require('../src/main/profiles/encryption');
const {preview,manage,rekey,clear} = require('../src/main/privacy/orion');

test('preview preserves tab order, ignores private links and removes query and fragment data',()=>{
  const result=preview(['file:///Users/secret','https://a.example/post#hi','javascript:alert(1)',
    'https://b.example/?q=private','https://a.example/2','https://a.example/2',
    'https://a.example/signout','https://user:pass@a.example/','http://127.0.0.1:80/p',
    'https://a.example/%63allback/code','https://a.example/%ZZ','https://a.example/token/access']);
  assert.deepEqual(result,{urls:['https://a.example/post','https://b.example/','https://a.example/2','https://a.example/2'],trimmed:2,skipped:8});
  assert.ok(preview(Array(501).fill('https://example.org')).error);
});

test('encrypted Orion lists respect profile keys, containers, PIN updates and wipes',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ram-orion-store-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const first=generateKey(), next=generateKey();
  const data={action:'add',container:'work',name:'Window one',urls:['https://example.org/special']};
  const {groups:[group]}=manage(dir,first,data);
  assert.equal(fs.readFileSync(path.join(dir,'orion-work.enc')).includes('example.org'),false);
  assert.throws(()=>manage(dir,next,{action:'list',container:'work'}));
  assert.throws(()=>manage(dir,first,{...data,container:'../file'}));
  assert.throws(()=>manage(dir,first,{...data,urls:['javascript:alert(1)']}));
  assert.ok(manage(dir,first,data).error);
  manage(dir,first,{...data,container:'social'});
  manage(dir,first,{action:'check',id:group.id,container:'work',site:'example.org',checked:true});
  rekey(dir,first,next);
  assert.deepEqual(manage(dir,next,{action:'list',container:'work'}).groups[0].checked,['example.org']);
  clear(dir,'social');
  assert.equal(manage(dir,next,{action:'list',container:'social'}).groups.length,0);
  assert.equal(manage(dir,next,{action:'list',container:'work'}).groups.length,1);
  clear(dir);
  assert.deepEqual(fs.readdirSync(dir),[]);
});
