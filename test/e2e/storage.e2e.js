'use strict';
const { test, expect } = require('@playwright/test');
const { _electron: electron } = require('playwright');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

let app, page, dir, server, origin, requests;

async function launch() {
  const exe = process.env.RAM_TEST_EXE;
  app = await electron.launch({
    ...(exe ? {executablePath:exe} : {}),
    args:[...(exe ? [] : [path.resolve(__dirname,'../..')]),'--use-mock-keychain'],
    env:{...process.env, NODE_ENV:'test', RAM_USER_DATA:dir, RAM_REQUIRE_VPN:'1', RAM_PROXY_URL:''}
  });
  page = await app.firstWindow();
  await expect(page.locator('.tab.active, #pinOverlay.show').first()).toBeVisible();
  await expect(page.locator('#storageDetails')).not.toBeEmpty();
  await consent(true);
}

async function consent(yes) {
  await app.evaluate(({dialog}, yes) => {
    dialog.showMessageBox = async () => ({response:yes ? 1 : 0});
  },yes);
}

async function restart() {
  await app.close();
  app = null;
  requests = 0;
  await launch();
}

test.beforeEach(async()=>{
  dir = fs.mkdtempSync(path.join(os.tmpdir(),'ram-site-test-'));
  requests = 0;
  server = http.createServer((req,res)=>{
    if (req.url === '/favicon.ico') { res.writeHead(204); return res.end(); }
    requests++;
    res.setHeader('Content-Type','text/html');
    res.setHeader('Cache-Control','no-store');
    const cookie = req.headers.cookie || '';
    if (req.url === '/signin') {
      res.setHeader('Set-Cookie',[
        'remember=sample; Max-Age=3600; Path=/; HttpOnly; SameSite=Lax',
        'temporary=sample; Path=/; HttpOnly; SameSite=Lax'
      ]);
      return res.end('<script>localStorage.setItem("color","mint");location.replace("/work")</script>');
    }
    const state = cookie.includes('remember=sample') ? 'Member' : 'Guest';
    const temp = cookie.includes('temporary=sample') ? 'once' : 'none';
    res.end('<script>document.title="'+state+' '+temp+' "+(localStorage.color||"empty")</script>');
  });
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  origin = 'http://127.0.0.1:'+server.address().port;
  await launch();
});
test.afterEach(async()=>{
  await app?.close();
  await new Promise(resolve=>server.close(resolve));
  fs.rmSync(dir,{recursive:true,force:true});
});

async function visit(route,title) {
  await page.fill('#urlInput',origin+route);
  await page.press('#urlInput','Enter');
  await expect(page.locator('.tab.active')).toContainText(title);
}

async function remember() {
  const r = await page.evaluate(()=>phantom.storage.remember(true));
  expect(r.ok).toBe(true);
  await expect(page.locator('#storageChip')).toHaveText('Persistent');
}

test('private default, cancellation, persistent sign-in, automatic restore and return to private', async()=>{
  await expect(page.locator('#storageChip')).toHaveText('Private');
  await visit('/signin','Member once mint');
  await consent(false);
  await page.click('#storageChip');
  await page.click('#sRemember + span');
  await expect(page.locator('#sRemember')).not.toBeChecked();
  await page.click('#settingsClose');
  await restart();
  await expect(page.locator('.tab.active')).toContainText('Guest none empty');
  await page.click('#storageChip');
  await page.click('#sRemember + span');
  await expect(page.locator('#storageChip')).toHaveText('Persistent');
  await expect(page.locator('#statusWipe')).toHaveText('Auto-wipe off');
  await expect(page.locator('#sWipeInterval')).toHaveValue('0');
  await expect(page.locator('#wipeIntervalPanelSelect')).toHaveValue('0');
  await visit('/signin','Member once mint');
  await restart();
  await expect(page.locator('.tab.active')).toContainText('Member none mint');
  await expect(page.locator('#storageChip')).toHaveText('Persistent');
  expect(await page.evaluate(()=>phantom.wipe.getCountdown())).toMatchObject({seconds:null});
  expect((await page.evaluate(()=>phantom.storage.remember(false))).ok).toBe(true);
  await restart();
  await expect(page.locator('#storageChip')).toHaveText('Private');
  await remember();
  await visit('/work','Guest none empty');
});

test('a tab change while setting a PIN survives restart in the correct session',async()=>{
  await remember();
  await visit('/signin','Member once mint');
  // Hold the PIN save between the initial snapshot flush and key rotation.
  // A page can still navigate in this interval, even with Settings open.
  await app.evaluate(()=>{
    const files=process.getBuiltinModule('fs/promises');
    const rename=files.rename;
    const gate=new Promise(resolve=>{globalThis.resumeSave=resolve;});
    files.rename=async function(from,to) {
      if (String(to).endsWith('pin.safe')) {
        files.rename=rename;
        globalThis.saving=true;
        await gate;
      }
      return rename(from,to);
    };
  });
  await page.evaluate(async()=>{
    window.savingPin=phantom.pin.set((await phantom.profiles.active()).uuid,'5917');
  });
  try {
    await expect.poll(()=>app.evaluate(()=>!!globalThis.saving)).toBe(true);
    await page.evaluate(async()=>{
      createTab({container:'work',active:false});
      _doSnapshotTabs();
      await phantom.profiles.active();
    });
  } finally {
    await app.evaluate(()=>globalThis.resumeSave());
  }
  expect((await page.evaluate(()=>window.savingPin)).ok).toBe(true);
  // Let a stale debounce timer fire before quitting.
  await page.waitForTimeout(1100);
  await restart();
  await page.keyboard.type('5917');
  await expect(page.locator('#pinOverlay')).toBeHidden();
  expect(await page.evaluate(()=>[...tabs.values()].map(t=>t.container))).toEqual(['default','work']);
  await expect(page.locator('.tab.active')).toContainText('Member none mint');
});

test('a failed restore leaves the encrypted tab list intact until explicit reset',async()=>{
  await remember();
  await visit('/signin','Member once mint');
  const uuid=await page.evaluate(async()=>(await phantom.profiles.active()).uuid);
  const file=path.join(dir,'profiles',uuid,'tab-snapshot.enc');
  await app.close(); app=null;
  const original=fs.readFileSync(file);
  const damaged=original.subarray(0,20);
  fs.writeFileSync(file,damaged);
  await launch();
  await page.evaluate(()=>createTab());
  await app.close(); app=null;
  expect(fs.readFileSync(file).equals(damaged)).toBe(true);
  fs.writeFileSync(file,original);
  await launch();
  await expect(page.locator('.tab.active')).toContainText('Member none mint');
  await app.close(); app=null;
  fs.writeFileSync(file,damaged);
  await launch();
  await expect(page.locator('#browserToast')).toContainText('saved tabs');
  await page.evaluate(()=>phantom.privacy.panic());
  expect(fs.existsSync(file)).toBe(false);
});

test('PIN gates startup requests and Panic clears persistent data while locked',async()=>{
  await remember();
  const result = await page.evaluate(async()=>phantom.pin.set((await phantom.profiles.active()).uuid,'5917'));
  expect(result.ok).toBe(true);
  await visit('/signin','Member once mint');
  await restart();
  await expect(page.locator('#pinOverlay')).toBeVisible();
  expect(requests).toBe(0);
  await page.keyboard.type('5917');
  await expect(page.locator('.tab.active')).toContainText('Member none mint');
  await restart();
  await page.evaluate(()=>phantom.privacy.panic());
  await expect(page.locator('#pinOverlay')).toBeVisible();
  await restart();
  await page.keyboard.type('5917');
  await expect(page.locator('#pinOverlay')).toBeHidden();
  await visit('/work','Guest none empty');
});

test('persistent profiles and their containers stay separate and a full wipe survives restart',async()=>{
  await remember();
  await visit('/signin','Member once mint');
  await page.click('#tabBarNewBtn');
  await page.click('[data-space=work]');
  await visit('/work','Guest none empty');
  const original = await page.evaluate(async()=>{
    const first = await phantom.profiles.active();
    const second = await phantom.profiles.create({name:'Second'});
    await phantom.profiles.switch(second.uuid);
    return first.uuid;
  });
  await expect(page.locator('#storageChip')).toHaveText('Private');
  await remember();
  await visit('/work','Guest none empty');
  await page.evaluate(uuid=>phantom.profiles.switch(uuid),original);
  await expect(page.locator('#storageChip')).toHaveText('Persistent');
  await visit('/work','Member once mint');
  await page.evaluate(()=>phantom.wipe.triggerNow());
  await restart();
  await visit('/work','Guest none empty');
  await expect(page.locator('#statusWipe')).toHaveText('Auto-wipe off');
});

test('saved mode has independent opt-in timers and Wipe on Quit',async()=>{
  await remember();
  await page.click('#storageChip');
  await page.selectOption('#sWipeInterval','6');
  await expect.poll(()=>page.evaluate(async()=>(await phantom.wipe.getInterval()).hours)).toBe(6);
  await expect(page.locator('#storageDetails')).toContainText('every 6 hours');
  await page.click('#sWipeOnQuit + span');
  await expect.poll(()=>page.evaluate(async()=>(await phantom.storage.get()).wipeOnQuit)).toBe(true);
  await page.click('#settingsClose');
  await visit('/signin','Member once mint');
  await restart();
  expect(await page.evaluate(()=>phantom.storage.get())).toMatchObject({remember:true,hours:6,wipeOnQuit:true});
  await visit('/work','Guest none empty');
  await page.evaluate(()=>phantom.wipe.setInterval(0));
  expect((await page.evaluate(()=>phantom.wipe.getCountdown())).seconds).toBeNull();
});

test('Wipe on Quit also clears a saved profile after switching away',async()=>{
  await remember();
  await visit('/signin','Member once mint');
  const original = await page.evaluate(async()=>{
    const first = await phantom.profiles.active();
    await phantom.storage.wipeOnQuit(true);
    const second = await phantom.profiles.create({name:'Second'});
    await phantom.profiles.switch(second.uuid);
    return first.uuid;
  });
  await restart();
  await page.evaluate(uuid=>phantom.profiles.switch(uuid),original);
  await expect(page.locator('#storageChip')).toHaveText('Persistent');
  await visit('/work','Guest none empty');
});

test('container wipe removes the selected saved session only',async()=>{
  await remember();
  await visit('/signin','Member once mint');
  await page.click('#tabBarNewBtn');
  await page.click('[data-space=work]');
  await visit('/signin','Member once mint');
  expect((await page.evaluate(()=>phantom.wipe.container('work'))).ok).toBe(true);
  await expect(page.locator('.tab')).toHaveCount(1);
  await restart();
  await expect(page.locator('.tab.active')).toContainText('Member none mint');
  await page.click('#tabBarNewBtn');
  await page.click('[data-space=work]');
  await visit('/work','Guest none empty');
});

test('failed PIN changes and unlocks share a cooldown across windows and restarts', async()=>{
  const uuid = await page.evaluate(async()=>{
    const {uuid} = await phantom.profiles.active();
    await phantom.pin.setLimit(3);
    if (!(await phantom.pin.set(uuid,'2914')).ok) throw Error('PIN setup failed');
    return uuid;
  });
  const opened = app.waitForEvent('window');
  await app.evaluate(({Menu})=>Menu.getApplicationMenu().items.find(i=>i.label==='File')
    .submenu.items.find(i=>i.label==='New Window').click());
  const other = await opened;
  await expect(other.locator('#pinOverlay')).toBeVisible();
  expect((await page.evaluate(uuid=>phantom.pin.set(uuid,'2412','5000'),uuid)).result).toBe('invalid-pin');
  expect((await other.evaluate(uuid=>phantom.security.unlock(uuid,'2914'),uuid)).result).toBe('locked');
  await restart();
  expect(await page.evaluate(()=>phantom.pin.limit())).toBe(3);
  expect((await page.evaluate(uuid=>phantom.security.unlock(uuid,'2914'),uuid)).result).toBe('locked');
  await expect(page.locator('#pinOverlay')).toBeVisible();
});

test('opt-in CyberGhost startup waits for PIN and explicit disconnect removes preference', async()=>{
  test.skip(!process.env.RAM_TEST_ENGINE,'Requires CyberGhost');
  const uuid = await page.evaluate(async()=>{
    const {uuid} = await phantom.profiles.active();
    await phantom.pin.set(uuid,'2741');
    return uuid;
  });
  await page.click('#btnVpn');
  await page.selectOption('#engineCountry','Germany');
  await page.click('#engineToggle');
  await expect(page.locator('#engineToggle')).toHaveAttribute('data-phase','connected',{timeout:15000});
  await page.locator('#engineReconnect').evaluate(el=>el.click());
  await expect.poll(()=>page.evaluate(async()=>(await phantom.engine.status()).reconnect)).toBe('Germany');
  await restart();
  expect((await page.evaluate(()=>phantom.engine.status())).phase).toBe('blocked');
  await page.keyboard.type('2741');
  await expect(page.locator('#pinOverlay')).toBeHidden({timeout:15000});
  const state = await page.evaluate(()=>phantom.engine.status());
  expect(state.phase).toBe('connected');
  expect(state.country).toBe('Germany');
  expect((await page.evaluate(()=>phantom.profiles.active())).uuid).toBe(uuid);
  expect((await page.evaluate(()=>phantom.engine.disconnect())).reconnect).toBe('');
  await restart();
  expect((await page.evaluate(()=>phantom.engine.status())).phase).toBe('idle');
});

test('reaching the PIN limit at locked startup clears saved sign-ins and tabs',async()=>{
  await remember();
  const uuid = await page.evaluate(async()=>{
    const {uuid}=await phantom.profiles.active();
    await phantom.pin.setLimit(3);
    if (!(await phantom.pin.set(uuid,'6351')).ok) throw Error('PIN setup failed');
    return uuid;
  });
  await visit('/signin','Member once mint');
  await app.close();
  app = null;
  const profile = path.join(dir,'profiles',uuid);
  const saved = path.join(profile,'tab-snapshot.enc');
  expect(fs.existsSync(saved)).toBe(true);
  // Seed two prior attempts with an expired deadline in this scratch profile.
  fs.writeFileSync(path.join(profile,'pin-attempts.json'),JSON.stringify({count:2,until:0,pending:false}));
  await launch();
  const response = await page.evaluate(uuid=>phantom.security.unlock(uuid,'1111'),uuid);
  expect(response.result).toBe('panic');
  await expect(page.locator('#pinOverlay')).toBeVisible();
  expect(fs.existsSync(saved)).toBe(false);
  await restart();
  await page.keyboard.type('6351');
  await expect(page.locator('#pinOverlay')).toBeHidden();
  await visit('/work','Guest none empty');
});

test('start page status preference survives restart and stays with its profile',async()=>{
  const id=await page.evaluate(async()=>(await phantom.profiles.active()).uuid);
  await page.click('#btnSettings');
  await page.click('#wStatusStrip + span');
  await expect.poll(()=>page.evaluate(async id=>(await phantom.profiles.getPrefs(id)).dashboardWidgets?.wStatusStrip,id)).toBe(false);
  await restart();
  await expect(page.locator('#dashStatusStrip')).toBeHidden();
  await expect(page.locator('#wStatusStrip')).not.toBeChecked();
  await page.evaluate(async()=>{
    const other=await phantom.profiles.create({name:'Clean'});
    await phantom.profiles.switch(other.uuid,null);
  });
  await expect(page.locator('#dashStatusStrip')).toBeVisible();
  expect(await page.evaluate(id=>phantom.profiles.getPrefs(id),id)).toBeNull();
});

test('unreadable settings block a change of wipe interval, home page or PIN',async()=>{
  const uuid=await page.evaluate(async()=>(await phantom.profiles.active()).uuid);
  const file=path.join(dir,'profiles',uuid,'prefs.enc');
  fs.writeFileSync(file,'unreadable-test-fixture');
  const result=await page.evaluate(async id=>[
    await phantom.wipe.setInterval(6),
    await phantom.profiles.setHomepage(id,'https://example.test/'),
    await phantom.pin.set(id,'5243')
  ],uuid);
  expect(result.map(r=>r.ok)).toEqual([false,false,false]);
  expect(fs.readFileSync(file,'utf8')).toBe('unreadable-test-fixture');
  expect(await page.evaluate(async()=>(await phantom.profiles.active()).hasPin)).toBe(false);
});

test('move a live page by menu and drag without losing the session or reloading',async()=>{
  test.setTimeout(60000);
  await remember();
  const result=await page.evaluate(async()=>phantom.pin.set((await phantom.profiles.active()).uuid,'5917'));
  expect(result.ok).toBe(true);
  await visit('/signin','Member once mint');
  await page.evaluate(async()=>{
    createTab({active:false,useHome:false});
    await phantom.vault.setMode('session');
  });
  const main=await app.browserWindow(page);
  await main.evaluate(win=>win.setBounds({x:50,y:80,width:710,height:480}));
  const fixture=await app.evaluateHandle(({webContents},url)=>webContents.getAllWebContents().find(w=>w.getURL()===url),origin+'/work');
  await fixture.evaluate(w=>w.executeJavaScript('window.draft="unsent";history.pushState({},"","/work#draft")'));
  const check=async win=>{
    const shell=await app.browserWindow(win);
    await expect.poll(()=>shell.evaluate((window,guest)=>window.contentView.children.some(c=>c.webContents===guest),fixture)).toBe(true);
    expect(await fixture.evaluate(w=>w.executeJavaScript('[window.draft,localStorage.color,location.hash]'))).toEqual(['unsent','mint','#draft']);
    expect(await win.evaluate(async()=>(await phantom.vault.getMode()).mode)).toBe('session');
    expect(requests).toBe(2);
  };
  await check(page);
  const separate=async viaMenu=>{
    const tab=page.locator('.tab.active');
    const next=app.waitForEvent('window',{timeout:12000});
    if (viaMenu) {
      await tab.click({button:'right'});
      await page.locator('#ctxMoveWindow').click();
    } else {
      const b=await tab.boundingBox();
      await page.mouse.move(b.x+30,b.y+16);
      await page.mouse.down();
      await page.mouse.move(b.x+30,160,{steps:8});
      await page.mouse.up();
    }
    const child=await next;
    await expect(child.locator('.tab')).toHaveCount(1);
    await expect(page.locator('.tab')).toHaveCount(1);
    await check(child);
    return child;
  };
  const child=await separate(true);
  await fixture.evaluate(w=>w.executeJavaScript('document.title="Moved page"'));
  await expect(child.locator('.tab.active')).toHaveText(/Moved page/);
  await child.locator('.tab').click({button:'right'});
  await child.locator('#ctxMoveBack').click();
  await expect(page.locator('.tab')).toHaveCount(2);
  await check(page);
  await expect.poll(()=>child.isClosed()).toBe(true);
  const detached=await separate(false);
  const bounds=await (await app.browserWindow(detached)).evaluate(win=>win.getBounds());
  await page.evaluate(()=>phantom.security.lock());
  for (const win of [page,detached]) await expect(win.locator('#pinOverlay')).toBeVisible();
  expect(await detached.evaluate(()=>{
    const {id,url,title,container}=tabs.get(activeTabId);
    return phantom.tabs.move({id,url,title,container},'back');
  })).toBe(false);
  await restart();
  await expect(page.locator('#pinOverlay')).toBeVisible();
  expect(requests).toBe(0);
  const shells=()=>app.windows().filter(w=>w.url().endsWith('/phantom-browser-ui.html'));
  expect(shells()).toHaveLength(1);
  await page.keyboard.type('5917');
  await expect(page.locator('#pinOverlay')).toBeHidden();
  await expect.poll(()=>shells().length).toBe(2);
  const restored=shells().find(w=>w!==page);
  await expect(page.locator('.tab')).toHaveCount(1);
  await expect(restored.locator('.tab.active')).toContainText('Member none mint');
  expect(await (await app.browserWindow(restored)).evaluate(win=>win.getBounds())).toEqual(bounds);
  await restored.locator('.tab').click({button:'right'});
  await restored.locator('#ctxMoveBack').click();
  await expect.poll(()=>restored.isClosed()).toBe(true);
  await expect(page.locator('.tab')).toHaveCount(2);
  await expect(page.locator('.tab')).toContainText(['New Tab','Member none mint']);
});
