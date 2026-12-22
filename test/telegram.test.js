'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {settings,formatAlert,post,createRelay}=require('../src/main/privacy/telegram');
const token='1000000:'+'x'.repeat(35);
const config={token,chat:'-10000000001',topic:'22',enabled:true,previews:false};
const ok=async()=>({ok:true,json:async()=>({ok:true})});
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));

test('Telegram validates destinations and secrets, and permits changing chat without resubmitting a token',()=>{
  for (const chat of ['','0','1?x=1','123.45','https://other.invalid','a/b','-9999999999999999'])
    assert.equal(settings({...config,chat}).ok,false);
  for (const topic of ['-1','123.5','10000000000']) assert.equal(settings({...config,topic}).ok,false);
  for (const secret of ['bot'+token,token+'/other',token+'?leak',token+'\\'])
    assert.equal(settings({...config,token:secret}).ok,false);
  const changed=settings({...config,token:'',chat:'@new_group'},config);
  assert.deepEqual(changed.value,{...config,chat:'@new_group'});
});

test('Telegram only uses the fixed HTTPS API, with a plain, link-preview-free message',async()=>{
  const response=await post(async(url,options)=>{
    assert.equal(url,'https://api.telegram.org/bot'+token+'/sendMessage');
    assert.equal(options.method,'POST');
    assert.equal(options.redirect,'error');
    assert.equal(options.credentials,'omit');
    assert.equal(options.cache,'no-store');
    assert.deepEqual(JSON.parse(options.body),{chat_id:config.chat,message_thread_id:22,
      text:'<test>',protect_content:true,link_preview_options:{is_disabled:true}});
    return ok();
  },config,'<test>');
  assert.ok(response.ok);
  for (const send of [async()=>{throw Error(token);},async()=>({status:400,json:async()=>({description:token})})]) {
    const result=await post(send,config,'x');
    assert.equal(result.ok,false);
    assert.equal(JSON.stringify(result).includes(token),false);
  }
});
test('Telegram drops message contents by default and hides identifiers when locked',()=>{
  const notice={source:'Window 4 · Tab Z',heading:'Avery',detail:'Hi'};
  assert.equal(formatAlert(notice,false),notice.source);
  assert.equal(formatAlert(notice,true),'Window 4 · Tab Z\nAvery\nHi');
  assert.equal(formatAlert({...notice,redacted:true},true),'RAM Browser · Private notification');
});
test('a simultaneous 20-account burst stays within Telegram limits, without lost labels',async()=>{
  const deliveries=[];
  const relay=createRelay({canSend:()=>true,fetch:async(_,options)=>{deliveries.push(JSON.parse(options.body));return ok();}});
  relay.configure(config);
  assert.equal(JSON.stringify(relay.state()).includes(token),false);
  for(let i=1;i<=20;i++) relay.forward({source:'Discord · Tab '+i,detail:'Secret'});
  await wait(320);
  assert.equal(deliveries.length,1);
  assert.deepEqual(deliveries[0].text.split('\n\n'),Array.from({length:20},(_,i)=>'Discord · Tab '+(i+1)));
});
test('changing recipients, blocking the network and disconnecting never redirect pending messages',async()=>{
  let allowed=true;
  const calls=[];
  const relay=createRelay({canSend:()=>allowed,fetch:async(_,options)=>{calls.push(options);return ok();}});
  relay.forward({source:'Disabled'});
  relay.configure(config);
  relay.forward({source:'Private'});
  relay.configure({...config,chat:'7777'});
  relay.forward({source:'New'});
  await wait(300);
  assert.deepEqual(calls.map(c=>JSON.parse(c.body).text),['New']);
  relay.configure(config);
  allowed=false;
  relay.forward({source:'Network blocked'});
  await wait(300);
  assert.match(relay.state().status,/blocked/);
  allowed=true;
  relay.forward({source:'Cancelled'});
  relay.configure(null);
  await wait(300);
  assert.equal(calls.length,1);
});
test('rate limits are respected and an in-flight test can be cancelled on lock',async()=>{
  const result=await post(async()=>({status:429,json:async()=>({parameters:{retry_after:8}})}),config,'x');
  assert.equal(result.retry,8);
  const relay=createRelay({canSend:()=>true,fetch:(_,options)=>new Promise((_,reject)=>{
    options.signal.addEventListener('abort',()=>reject(Error(token)));
  })});
  const pending=relay.test(config);
  relay.stop();
  const answer=await pending;
  assert.equal(answer.ok,false);
  assert.equal(JSON.stringify(answer).includes(token),false);
});
test('two-tab receipts exclude unrelated messages and fail closed on rejection or reset',async()=>{
  const sent=[];
  const relay=createRelay({canSend:()=>true,fetch:async(_,options)=>{
    const text=JSON.parse(options.body).text;
    sent.push(text);
    return text==='Rejected' ? {status:403,ok:false,json:async()=>({ok:false})} : ok();
  }});
  relay.configure(config);
  const first=relay.forward({source:'A'},true);
  const second=relay.forward({source:'B'},true);
  relay.forward({source:'Unrelated'});
  assert.deepEqual(await Promise.all([first,second]),[true,true]);
  assert.deepEqual(sent,['A\n\nB']);
  assert.equal(relay.idle(),false);
  relay.configure(config);
  assert.equal(await relay.forward({source:'Rejected'},true),false);
  const pending=relay.forward({source:'Cancelled'},true);
  relay.configure({...config,chat:'76543'});
  assert.equal(await pending,false);
  assert.equal(relay.idle(),true);
  assert.deepEqual(sent,['A\n\nB','Rejected']);
});
