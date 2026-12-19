'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { parseExport } = require('../src/main/privacy/cookie-import');
const { isLocalAddress, sanitiseUrl } = require('../src/shared/link-sanitiser');

const sample = { domain: 'docs.example.com', name:'theme', value:'blue', secure:true, sameSite:'Lax', httpOnly:true };
test('WebExtension JSON preserves scope, flags and expiry', () => {
  const {cookies,skipped} = parseExport(JSON.stringify({cookies:[
    sample, {...sample,domain:'.example.com',expirationDate:3000,path:'/docs',sameSite:'none'}
  ]}),1000);
  assert.equal(skipped,0);
  assert.deepEqual(cookies[0],{ url:'https://docs.example.com/',name:'theme',value:'blue',httpOnly:true,secure:true,sameSite:'lax',path:'/' });
  assert.equal(cookies[1].domain,'.example.com');
  assert.equal(cookies[1].sameSite,'no_restriction');
  assert.equal(cookies[1].expirationDate,3000);
});
test('Netscape text supports HttpOnly, subdomains and empty values',()=>{
  const data = parseExport('# Netscape HTTP Cookie File\r\n#HttpOnly_.example.com\tTRUE\t/\tTRUE\t0\tcolor\t\r\n');
  assert.equal(data.cookies[0].value,'');
  assert.equal(data.cookies[0].httpOnly,true);
  assert.equal(data.cookies[0].domain,'.example.com');
  assert.equal(data.cookies[0].expirationDate,undefined);
});
test('invalid, expired and partitioned records are skipped without widening scope',()=>{
  const bad = [{domain:'com'}, {domain:'github.io'}, {domain:'a.test/path'}, {domain:'localhost'}, {name:'__Host-data',hostOnly:false},
    {secure:false,sameSite:'none'}, {expires:100}, {partitionKey:{}}, {value:'test\n'}, {path:5}, {secure:'false'}, {value:'x'.repeat(4100)}];
  const data = parseExport(JSON.stringify(bad.map(x=>({...sample,...x}))),101);
  assert.equal(data.skipped,bad.length);
  assert.equal(data.cookies.length,0);
  assert.throws(()=>parseExport('{"oops":true}'));
  assert.throws(()=>parseExport(JSON.stringify(Array(5001).fill(sample))));
});
test('local exceptions require real local hosts or IP literals',()=>{
  for (const host of ['fc.example.com','fd.example.com','127.0.0.1.example.com','10.site.org','192.168.example']) {
    assert.equal(isLocalAddress('https://'+host),false);
  }
  for (const host of ['[fd12::1]','[fe80::1]','127.0.0.1','localhost']) assert.ok(isLocalAddress('https://'+host));
});
test('link settings are independent',()=>{
  const url='https://google.com/url?q=https%3A%2F%2Fexample.com%2F%3Futm_campaign%3Da&utm_source=b';
  assert.equal(sanitiseUrl(url,{strip:false}), 'https://example.com/?utm_campaign=a');
  assert.equal(sanitiseUrl(url,{unwrap:false}),url.split('&')[0]);
});
