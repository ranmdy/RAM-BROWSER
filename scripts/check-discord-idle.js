'use strict';

// Run directly under Electron. Playwright enables focus emulation on each
// page, which would invalidate the document.hasFocus check below.
const {app,BrowserWindow,Notification,webContents}=require('electron');
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ram-idle-'));
Object.assign(process.env,{NODE_ENV:'test',RAM_USER_DATA:dir,RAM_REQUIRE_VPN:'0',RAM_PROXY_URL:'',PHANTOM_PROXY_URL:''});
app.commandLine.appendSwitch('use-mock-keychain');
app.commandLine.appendSwitch('mute-audio');
app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND');
require('../package.json').ramWorkspace='discord';
let sent=0;
Notification.prototype.show=function(){sent++;};
Notification.removeGroup=()=>{};
app.on('session-created',ses=>{
  ses.protocol.handle('https',()=>new Response('<title>Offline idle test</title><body>Testing Discord tab timers offline</body>',
    {headers:{'content-type':'text/html'}}));
});
app.once('quit',()=>fs.rmSync(dir,{recursive:true,force:true}));
require('../src/main/index.js');

async function verify() {
  const pages=()=>webContents.getAllWebContents().filter(w=>w.getTitle()==='Offline idle test');
  for (let i=0;i<80 && pages().length<20;i++) await wait(500);
  const docs=pages();
  assert.equal(docs.length,20);
  assert.equal(new Set(docs.map(w=>w.session)).size,20);
  assert.ok(docs.every(w=>!w.getBackgroundThrottling()));
  const win=BrowserWindow.getAllWindows()[0];
  await win.webContents.executeJavaScript('void phantom.privateAlerts.set({enabled:true,locked:false,illustrated:false})');
  win.minimize();
  await wait(1000);
  assert.ok(win.isMinimized());
  const run=script=>Promise.all(docs.map(w=>w.executeJavaScript(script)));
  await run(`
    window.check={last:performance.now(),max:0,ticks:0};
    window.tick=setInterval(()=>{
      const now=performance.now();
      check.max=Math.max(check.max,now-check.last);
      check.last=now;
      if (++check.ticks===240) new Notification("Offline test",{body:"Timer reached 60 seconds"});
    },250);
    void 0;`);
  console.log('Minimized with 20 independent offline timers.');
  await wait(65000);
  assert.ok(win.isMinimized());
  const states=await run('clearInterval(tick); ({...check,focus:document.hasFocus(),visibility:document.visibilityState})');
  const min=Math.min(...states.map(s=>s.ticks));
  console.log('Minimized 65s, minimum ticks',min,'worst gap ms',Math.ceil(Math.max(...states.map(s=>s.max))),
    'focused',states.filter(s=>s.focus).length,'visible',states.filter(s=>s.visibility==='visible').length,'notifications',sent);
  assert.ok(min>=240);
  assert.ok(states.every(s=>!s.focus));
  assert.equal(sent,20);
}
app.whenReady().then(verify).then(()=>app.quit()).catch(err=>{console.error(err);app.exit(1);});
