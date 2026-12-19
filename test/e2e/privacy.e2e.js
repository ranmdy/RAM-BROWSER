'use strict';
const {test,expect} = require('@playwright/test');
const { _electron: electron } = require('playwright');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');

let app, page, dir;
test.beforeAll(async()=>{
  dir = fs.mkdtempSync(path.join(os.tmpdir(),'ram-isolation-'));
  await launch();
});
async function launch() {
  app = await electron.launch({
    ...(process.env.RAM_TEST_EXE ? {executablePath:process.env.RAM_TEST_EXE, args:['--use-mock-keychain']} : {args:[path.resolve(__dirname,'../..'),'--use-mock-keychain']}),
    env:{...process.env,RAM_USER_DATA:dir,RAM_REQUIRE_VPN:'1',RAM_PROXY_URL:'',NODE_ENV:'test'}
  });
  page = await app.firstWindow();
  await page.waitForSelector('#spaces button',{state:'attached'});
}
test.afterAll(async()=>{
  await app?.close();
  fs.rmSync(dir,{recursive:true,force:true});
});

const count = container => app.evaluate(async({session},container)=>{
  const s = session.fromPartition('ram-'+container);
  const records = await s.cookies.get({name:'testColor'});
  return {count:records.length, persistent:s.isPersistent()};
},container);

test('consent, selected cookie destination and profile isolation',async()=>{
  const file = path.join(dir,'example.json');
  fs.writeFileSync(file,JSON.stringify([{domain:'docs.example.com',name:'testColor',value:'synthetic',httpOnly:true,secure:true}]));
  await app.evaluate(({dialog},file)=>{
    dialog.showOpenDialog = async()=>({canceled:false,filePaths:[file]});
    dialog.showMessageBox = async()=>({response:0});
  },file);
  await page.click('#btnSettings');
  await page.click('[data-section=import]');
  await page.selectOption('#cookieTarget','work');
  await page.click('#importCookies');
  await expect(page.locator('#importCookies')).toBeEnabled();
  expect((await count('work')).count).toBe(0);
  await app.evaluate(({dialog})=>{dialog.showMessageBox = async()=>({response:1});});
  await page.click('#importCookies');
  await expect(page.locator('#importResult')).toContainText('1 imported');
  await expect(page.locator('body')).not.toContainText('synthetic');
  expect(await count('work')).toEqual({count:1,persistent:false});
  expect((await count('default')).count).toBe(0);
  await page.click('#settingsClose');
  const result=await page.evaluate(async()=>{
    const p=await phantom.profiles.create({name:'Test'});
    return phantom.profiles.switch(p.uuid);
  });
  expect(result.result).toBe('ok');
  expect((await count('work')).count).toBe(0);
});

test('real tab stays in the chosen container and a panel hides the native view', async()=>{
  const server=http.createServer((_req,res)=>res.end('<title>Local tab</title>'));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  try {
    await page.click('[data-space=finance]');
    await page.fill('#dashboardSearch','http://127.0.0.1:'+server.address().port);
    await page.press('#dashboardSearch','Enter');
    await expect(page.locator('.tab.active')).toContainText('Local tab');
    const attached = () => app.evaluate(({BrowserWindow,session})=>{
      const views=BrowserWindow.getAllWindows()[0].contentView.children;
      return views.some(v=>v.webContents?.session===session.fromPartition('ram-finance'));
    });
    await expect.poll(attached).toBe(true);
    const viewId = () => app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].contentView.children.find(v=>v.webContents)?.webContents.id);
    const originalView = await viewId();
    const back = page.getByRole('button',{name:'Back to browser'});
    for (const [width,height] of [[1280,840],[500,400]]) {
      await app.evaluate(({BrowserWindow},size)=>BrowserWindow.getAllWindows()[0].setSize(...size),[width,height]);
      await page.click('#btnSettings');
      await page.click('[data-section=about]');
      await expect(back).toBeInViewport({ratio:1});
      await back.click();
      await expect(page.locator('#settingsView')).toBeHidden();
      await expect.poll(viewId).toBe(originalView);
      await expect(page.locator('.tab.active')).toContainText('Local tab');
    }
    await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(1280,840));
    await page.click('#btnPrivacy');
    await expect.poll(attached).toBe(false);
    await page.keyboard.press('Escape');
    await expect.poll(attached).toBe(true);
    await page.evaluate(()=>phantom.wipe.triggerNow());
    await expect.poll(attached).toBe(false);
  } finally { server.close(); }
});

test('a blocked navigation shows recovery actions without a padlock', async()=>{
  await page.fill('#dashboardSearch','https://blocked.invalid/');
  await page.press('#dashboardSearch','Enter');
  await expect(page.locator('#errorMessage')).toContainText('RAM blocked');
  await expect(page.locator('.lock-icon')).toBeHidden();
  await page.click('#checkNetwork');
  await expect(page.locator('#engineToggle')).toBeVisible();
  await page.click('#settingsClose');
  await page.evaluate(()=>phantom.wipe.triggerNow());
  await expect(page.locator('#loadFailure')).toBeHidden();
});

test('environment enforcement survives renderer preferences and routes through a local proxy',async()=>{
  const status = await page.evaluate(async()=>{
    phantom.settings.setRequireVpn(false);
    return phantom.network.getStatus();
  });
  expect(status.blocked).toBe(true);
  expect(await app.evaluate(async({session})=>{
    try { await session.fromPartition('ram-work').fetch('https://blocked.invalid'); }
    catch(err){return err.message;}
  })).toContain('ERR_BLOCKED_BY_CLIENT');
  const server=http.createServer();
  let host;
  server.on('connect',(req,socket)=>{host=req.url;socket.end('HTTP/1.1 403 Forbidden\r\n\r\n');});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  try {
    const reply=await page.evaluate(port=>phantom.network.setProxy('http://127.0.0.1:'+port),server.address().port);
    expect(reply.ok).toBe(true);
    await app.evaluate(async({session})=>{
      try {await session.fromPartition('ram-research').fetch('https://proxy-test.invalid/');} catch {}
    });
    expect(host).toEqual('proxy-test.invalid:443');
    await page.evaluate(()=>phantom.privacy.panic());
    const route=await app.evaluate(({session})=>session.fromPartition('ram-research').resolveProxy('https://proxy-test.invalid/'));
    expect(route).toContain('PROXY 127.0.0.1:'+server.address().port);
    await page.evaluate(()=>phantom.network.disconnect());
    expect((await page.evaluate(()=>phantom.network.getStatus())).blocked).toBe(true);
  } finally {server.close();}
});

test('HTTPS proxy receives target hostname without a DNS transaction',async()=>{
  // A disposable profile, managed session and a loopback proxy. No external
  // service is used. The trace stays inside the test directory.
  const proxy=http.createServer();
  let connect;
  proxy.on('connect',(req,socket)=>{
    connect=req.url;
    socket.end('HTTP/1.1 403 Forbidden\r\n\r\n');
  });
  await new Promise(resolve=>proxy.listen(0,'127.0.0.1',resolve));
  const trace=path.join(dir,'synthetic-network.json');
  try {
    const result=await page.evaluate(port=>phantom.network.setProxy('http://127.0.0.1:'+port),proxy.address().port);
    expect(result.ok).toBe(true);
    await app.evaluate(async({session},trace)=>{
      const s=session.fromPartition('ram-work');
      await s.netLog.startLogging(trace);
      try {
        await s.resolveHost('ram-cache-control.invalid',{source:'localOnly'}).catch(()=>{});
        await s.fetch('https://ram-dns-canary.invalid/',{signal:AbortSignal.timeout(5000)});
      } catch {}
      finally {await s.netLog.stopLogging();}
    },trace);
    expect(connect).toBe('ram-dns-canary.invalid:443');
    const {constants,events}=JSON.parse(fs.readFileSync(trace,'utf8'));
    const names = Object.fromEntries(Object.entries(constants.logEventTypes).map(([k,v])=>[v,k]));
    // Chromium can consult its local cache after a rejected CONNECT. Compare
    // those tasks to a localOnly lookup on the same engine and reject DNS work.
    const requests = events.filter(e=>names[e.type]==='HOST_RESOLVER_MANAGER_REQUEST' && e.params?.host);
    const tasks = request => events.find(e=>e.source.id===request.source.id &&
      names[e.type]==='HOST_RESOLVER_MANAGER_TASK_SEQUENCE_CREATED')?.params.tasks;
    const control = requests.find(e=>e.params.host.includes('ram-cache-control.invalid'));
    expect(control).toBeDefined();
    expect(tasks(control)).toBeDefined();
    for (const request of requests.filter(e=>e.params.host.includes('ram-dns-canary.invalid'))) {
      expect(tasks(request)).toEqual(tasks(control));
    }
    expect(events.some(e=>/DNS_TRANSACTION|HOST_RESOLVER_SYSTEM_TASK/.test(names[e.type]) &&
      JSON.stringify(e.params||{}).includes('ram-dns-canary.invalid'))).toBe(false);
  } finally {
    proxy.close();
    fs.rmSync(trace,{force:true});
    await page.evaluate(()=>phantom.network.disconnect());
  }
});

test('CyberGhost routes regular tabs without another window, then blocks on wipe',async()=>{
  test.skip(!process.env.RAM_TEST_ENGINE,'Requires the optional macOS engine');
  await page.click('#btnVpn');
  await page.selectOption('#engineCountry','Netherlands');
  await page.click('#engineToggle');
  await expect(page.locator('#engineState')).toHaveText('CyberGhost · Netherlands',{timeout:20000});
  await expect(page.locator('#sTorEnabled')).toBeDisabled();
  await expect(page.locator('#sVpnConnect')).toBeDisabled();
  expect(await app.evaluate(async ({session,BrowserWindow})=>{
    const routes = await Promise.all(['default','work','social','research','finance'].map(name=>
      session.fromPartition('ram-'+name).resolveProxy('https://www.cloudflare.com/')));
    return BrowserWindow.getAllWindows().length===1 &&
      routes.every(route=>route.startsWith('HTTPS ') && !route.includes('DIRECT') && route===routes[0]);
  })).toBe(true);
  await page.click('#settingsBack');
  await expect(page.locator('#btnVpn')).toContainText('VPN on');
  expect((await page.evaluate(()=>phantom.network.disconnect())).ok).toBe(false);
  // Recreate every container while the helper remains connected.
  await app.evaluate(({dialog})=>{dialog.showMessageBox = async()=>({response:1});});
  const profile = await page.evaluate(()=>phantom.profiles.active());
  expect((await page.evaluate(()=>phantom.storage.remember(true))).ok).toBe(true);
  expect(await app.evaluate(async({session},uuid)=>{
    const url = 'https://www.cloudflare.com/';
    const previous = await session.fromPartition('ram-default').resolveProxy(url);
    const work = await session.fromPartition('persist:ram-'+uuid+'-work').resolveProxy(url);
    return previous.startsWith('HTTPS ') && work === previous;
  },profile.uuid)).toBe(true);
  expect((await page.evaluate(()=>phantom.storage.remember(false))).ok).toBe(true);
  const parent=path.join(dir,'vpn-sessions');
  await expect.poll(()=>fs.readdirSync(parent).length).toBe(1);
  await expect.poll(()=>fs.existsSync(path.join(parent,fs.readdirSync(parent)[0],'Local State'))).toBe(true);
  await page.evaluate(()=>phantom.wipe.triggerNow());
  expect(fs.readdirSync(parent)).toEqual([]);
  expect((await page.evaluate(()=>phantom.engine.status())).phase).toBe('blocked');
  expect((await page.evaluate(()=>phantom.network.getStatus())).blocked).toBe(true);
  await page.click('#btnVpn');
  await page.click('#engineReset');
  await expect(page.locator('#engineState')).toHaveText('Disconnected');
  await page.click('#settingsBack');
  expect((await page.evaluate(()=>phantom.network.getStatus())).blocked).toBe(true);
});

test('decoy unlock replaces the real profile and its session',async()=>{
  const result = await page.evaluate(async()=>{
    const real=await phantom.profiles.active();
    const set=await phantom.pin.set(real.uuid,'3529');
    const decoy=await phantom.pin.setDecoy(real.uuid,'8624','3529');
    return {uuid:real.uuid,ok:set.ok,decoy:decoy.ok};
  });
  expect(result.ok).toBe(true);
  expect(result.decoy).toBe(true);
  await app.evaluate(({session})=>session.fromPartition('ram-default').cookies.set({
    name:'testColor',value:'synthetic',url:'https://docs.example.com/'
  }));
  await page.evaluate(()=>phantom.security.lock());
  await expect(page.locator('#pinOverlay')).toBeVisible();
  await page.keyboard.type('8624');
  await expect(page.locator('#pinOverlay')).toBeHidden();
  expect((await page.evaluate(()=>phantom.profiles.active())).uuid).not.toBe(result.uuid);
  expect((await count('default')).count).toBe(0);
});

test('panic at locked startup removes saved tabs without unlocking',async()=>{
  const uuid=await page.evaluate(async()=>{
    const profile=await phantom.profiles.create({name:'Startup',pin:'2082'});
    await phantom.profiles.switch(profile.uuid,'2082');
    return profile.uuid;
  });
  await app.close();
  const saved=path.join(dir,'profiles',uuid,'tab-snapshot.enc');
  fs.writeFileSync(saved,'synthetic snapshot');
  fs.writeFileSync(saved+'.tmp','interrupted write');
  await launch();
  await expect(page.locator('#pinOverlay')).toBeVisible();
  expect(fs.existsSync(saved)).toBe(true);
  await page.evaluate(()=>phantom.privacy.panic());
  await expect(page.locator('#pinOverlay')).toBeVisible();
  expect(fs.existsSync(saved)).toBe(false);
  expect(fs.existsSync(saved+'.tmp')).toBe(false);
});
