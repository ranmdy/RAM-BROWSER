'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {id, flags, prepareProfile, extension, createCyberGhost, resolveEndpoint} = require('../src/main/cyberghost');

function preferences(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'ram-engine-prefs-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  prepareProfile(dir);
  const file = path.join(dir,'Default','Preferences');
  if (process.platform !== 'win32') assert.equal(fs.statSync(file).mode & 0o077, 0);
  return JSON.parse(fs.readFileSync(file,'utf8'));
}

test('the dedicated profile pins the requested store ID', t=>{
  assert.equal(id,'ffbkglfijbcbgblgflchnbphjdllaogb');
  assert.deepEqual(preferences(t).extensions.pinned_extensions,[id]);
});
test('the dedicated profile disables password saving and blocks device permissions',t=>{
  const prefs = preferences(t);
  assert.equal(prefs.credentials_enable_service,false);
  assert.equal(prefs.profile.password_manager_enabled,false);
  for(const name of ['notifications','media_stream_camera','media_stream_mic','geolocation']) {
    assert.equal(prefs.profile.default_content_setting_values[name],2);
  }
});
test('background host loads only the installed extension',()=>{
  assert.deepEqual(flags().filter(f=>f.startsWith('--load-extension')),['--load-extension='+extension]);
  assert.equal(flags().some(f=>/^--(remote-debugging|no-sandbox|disable-web-security|user-data-dir)/.test(f)),false);
});
test('both preferences and launch flags restrict non-proxied WebRTC traffic',t=>{
  assert.equal(preferences(t).webrtc.ip_handling_policy,'disable_non_proxied_udp');
  assert.ok(flags().includes('--force-webrtc-ip-handling-policy=disable_non_proxied_udp'));
});
test('closing an idle engine never removes another session or creates a profile',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ram-engine-idle-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const parent=path.join(dir,'vpn-sessions');
  fs.mkdirSync(path.join(parent,'session-unrelated'),{recursive:true});
  const engine=createCyberGhost({userData:dir,notify:()=>assert.fail('no child process should be started')});
  await engine.stop();
  assert.equal(engine.status().phase,'idle');
  assert.deepEqual(fs.readdirSync(parent),['session-unrelated']);
});

const setting = {levelOfControl:'controlled_by_this_extension',value:{mode:'pac_script',pacScript:{data:'synthetic PAC'}}};
const route = 'HTTPS test.test.nodes.gen4.ninja:9002';
test('rejects unowned, direct, insecure, malformed and fallback routes',async()=>{
  const resolver = {setProxy:async()=>{},resolveProxy:async()=>route};
  await assert.rejects(resolveEndpoint(resolver,{...setting,levelOfControl:'controlled_by_other_extensions'}));
  for (const value of ['DIRECT',route+'; DIRECT','PROXY localhost:1234','HTTPS unrelated.example:9002',
    'HTTPS test.test.nodes.gen4.ninja.example.com:9002', 'HTTPS user:pass@test.test.nodes.gen4.ninja:9002']) {
    await assert.rejects(resolveEndpoint({...resolver,resolveProxy:async()=>value},setting));
  }
});
function fixture(t,options = {}) {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(),'ram-host-test-'));
  const phases=[],routes=[];
  let lose, closed=0;
  const simulated = {setting, healthy:async()=>true,onLoss(cb){lose=cb;},async close(){closed++;}};
  const engine = createCyberGhost({userData,installed:()=>true,
    notify:s=>phases.push(s.phase),applyRoute:async url=>routes.push(url),closeConnections:async()=>{},
    resolver:()=>({setProxy:async()=>{},resolveProxy:async()=>route}),
    launch:async()=>simulated, ...options});
  t.after(async()=>{await engine.stop();fs.rmSync(userData,{recursive:true,force:true});});
  return {engine,phases,routes,lose:()=>lose(),closed:()=>closed};
}
test('loss of extension control blocks immediately and never falls back to direct',async t=>{
  const {engine,lose,routes,closed}=fixture(t);
  await engine.connect('Romania');
  assert.equal(engine.phase,'connected');
  lose();
  assert.equal(engine.phase,'disconnecting');
  await new Promise(resolve=>setImmediate(resolve));
  await engine.stop();
  assert.equal(closed(),1);
  assert.equal(engine.phase,'blocked');
  assert.deepEqual(routes,['https://test.test.nodes.gen4.ninja:9002']);
  await engine.stop(true);
  assert.equal(engine.phase,'idle');
  assert.equal(routes.at(-1),'');
});
test('failure in any partition leaves RAM blocked',async t=>{
  const {engine,closed}=fixture(t,{applyRoute:async()=>{throw Error('route failure');}});
  await engine.connect('Germany');
  assert.equal(engine.phase,'blocked');
  assert.equal(closed(),1);
});
test('a wipe during connection invalidates late routing results',async t=>{
  let finish;
  const {engine,phases,routes}=fixture(t,{launch:()=>new Promise(resolve=>{finish=resolve;})});
  const pending=engine.connect('Romania');
  await new Promise(resolve=>setImmediate(resolve));
  const stopped=engine.stop();
  finish({close:async()=>{}});
  await Promise.all([pending,stopped]);
  assert.equal(engine.phase,'blocked');
  assert.equal(phases.includes('connected'),false);
  assert.deepEqual(routes,[]);
});

test('crash recovery respects live owner and Chromium lock, ignores unrelated paths',async t=>{
  const {recoverSessions}=require('../src/main/cyberghost');
  const parent=fs.mkdtempSync(path.join(os.tmpdir(),'ram-reclaim-'));
  t.after(()=>fs.rmSync(parent,{recursive:true,force:true}));
  const make=(name,pid)=>{
    const dir=path.join(parent,name);
    fs.mkdirSync(dir);
    if(pid) fs.writeFileSync(path.join(dir,'.ram-owner'), JSON.stringify({version:1,pid}));
    return dir;
  };
  const abandoned=make('session-aaaaaa',1);
  const current=make('session-bbbbbb',2);
  const locked=make('session-cccccc',1);
  fs.symlinkSync(os.hostname()+'-2',path.join(locked,'SingletonLock'));
  const unknown=make('session-dddddd');
  const link=path.join(parent,'session-eeeeee');
  fs.symlinkSync(current,link);
  assert.equal(await recoverSessions(parent,pid=>pid===2),false);
  assert.equal(fs.existsSync(abandoned),false);
  for(const target of [current,locked,unknown,link]) assert.equal(fs.existsSync(target),true);
});

test('saved CyberGhost location blocks remote startup on missing engine', async t=>{
  const userData=fs.mkdtempSync(path.join(os.tmpdir(),'ram-boot-route-'));
  t.after(()=>fs.rmSync(userData,{recursive:true,force:true}));
  fs.writeFileSync(path.join(userData,'cyberghost-startup.json'),JSON.stringify({country:'Romania'}));
  const engine=createCyberGhost({userData,installed:()=>false,notify:()=>{},closeConnections:async()=>{}});
  await engine.initialize();
  await engine.resume();
  assert.equal(engine.phase,'blocked');
});
