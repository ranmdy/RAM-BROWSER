'use strict';

const { test, expect } = require('@playwright/test');
const { _electron:electron } = require('playwright');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

let app, page, dir;
async function launch() {
  const exe = process.env.RAM_TEST_EXE;
  app = await electron.launch({
    ...(exe ? {executablePath:exe} : {}),
    args:[...(exe ? [] : [path.resolve(__dirname,'../..')]), '--use-mock-keychain','--mute-audio'],
    env:{...process.env,NODE_ENV:'test',RAM_USER_DATA:dir,RAM_REQUIRE_VPN:'0',RAM_PROXY_URL:'',PHANTOM_PROXY_URL:''}
  });
  page = await app.firstWindow();
  await page.waitForSelector('.tab.active,#pinOverlay.show');
  // No real account, external navigation, system banners or sounds.
  await app.evaluate(({Notification,dialog})=>{
    globalThis.delivered = [];
    Notification.prototype.show = function() { globalThis.delivered.push(this); };
    Notification.removeGroup = ()=>{};
    Notification.prototype.close = function(){this.emit('close');};
    dialog.showMessageBox = async()=>({response:1});
  });
}
async function fixture(partition='ram-default') {
  await app.evaluate(({session},name)=>{
    session.fromPartition(name).protocol.handle('https', () => new Response(
      '<!doctype html><title>Local inbox</title><body>Test</body>',{headers:{'content-type':'text/html'}}));
  },partition);
}
async function visit(url='https://discord.com/channels/@me') {
  await page.fill('#urlInput',url);
  await page.press('#urlInput','Enter');
  await expect(page.locator('.tab.active')).toContainText('Local inbox');
  return app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].contentView.children.find(v=>v.webContents).webContents.id);
}
async function signal(id) {
  return app.evaluate(({webContents},id)=>webContents.fromId(id).executeJavaScript(`
    (() => {
      if(Notification.permission==='granted') new Notification('Private sender',{body:'Sensitive content',icon:'https://example.invalid/photo'});
      else window.dispatchEvent(new Event('ram-private-alert'));
      return Notification.permission;
    })()`),id);
}
const delivered = () => app.evaluate(()=>globalThis.delivered.map(n=>({title:n.title,body:n.body,silent:n.silent,sound:n.sound})));
test.beforeEach(async()=>{
  dir=fs.mkdtempSync(path.join(os.tmpdir(),'ram-alerts-'));
  await launch();
  // Existing native-banner tests explicitly choose that delivery mode.
  await page.evaluate(()=>phantom.privateAlerts.set({enabled:false,locked:false,illustrated:false}));
});
test.afterEach(async()=>{
  await app?.close();
  fs.rmSync(dir,{recursive:true,force:true});
});

test('Discord alert is generic and audible while locked, and Panic removes it',async()=>{
  await fixture();
  await page.click('#btnSettings');
  await page.click('[data-section=notifications]');
  await expect(page.locator('#discordAlerts')).not.toBeChecked();
  await expect(page.locator('#discordLocked')).toBeDisabled();
  await page.click('#discordAlerts + span');
  await expect(page.locator('#discordLocked')).toBeEnabled();
  await page.click('#discordLocked + span');
  await expect(page.locator('#discordLocked')).toBeEnabled();
  await page.click('#testPrivateAlert');
  await expect.poll(delivered).toHaveLength(1);
  await page.click('#settingsBack');
  const id = await visit();
  await page.evaluate(async()=>{
    const {uuid}=await phantom.profiles.active();
    if (!(await phantom.pin.set(uuid,'3856')).ok) throw Error('Could not set PIN');
    phantom.security.lock();
  });
  await expect(page.locator('#pinOverlay')).toBeVisible();
  expect(await signal(id)).toBe('granted');
  await expect(page.locator('#lockedAlert')).toBeVisible();
  await expect.poll(delivered).toHaveLength(2);
  const [,notice] = await delivered();
  expect(notice.title).toBe('RAM Browser');
  expect(notice.body).toBe('You have a new notification.');
  expect(notice.silent).toBe(false);
  if (process.platform==='darwin') {
    expect(notice.sound).toBe('RamAlert.wav');
    const source = path.resolve(__dirname,'../../build',notice.sound);
    const asset = fs.readFileSync(source);
    expect(asset.toString('ascii',8,12)).toBe('WAVE');
    expect(asset.readUInt32LE(40) / asset.readUInt32LE(28)).toBe(3);
    if (process.env.RAM_TEST_EXE) {
      const resources = await app.evaluate(() => process.resourcesPath);
      expect(fs.readFileSync(path.join(resources,notice.sound)).equals(asset)).toBe(true);
    }
  }
  await app.evaluate(({BrowserWindow})=>{
    globalThis.delivered[1].emit('click');
    BrowserWindow.getAllWindows()[0].webContents.send('download:done',{state:'completed',filename:'sensitive.pdf'});
  });
  await expect(page.locator('#pinOverlay')).toBeVisible();
  await expect(page.locator('#browserToast')).not.toContainText('sensitive.pdf');
  expect(await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].contentView.children.length)).toBe(0);
  await page.evaluate(()=>phantom.privacy.panic());
  await expect(page.locator('#lockedAlert')).toBeHidden();
  await expect(page.locator('#pinOverlay')).toBeVisible();
});

test('private alerts deny other origins and honor revocation and profile isolation',async()=>{
  await fixture();
  await page.evaluate(()=>phantom.privateAlerts.set({enabled:true,locked:false}));
  const fake = await visit('https://discord.com.example.org/');
  expect(await signal(fake)).not.toBe('granted');
  await page.click('#tabBarNewBtn');
  const id=await visit();
  expect(await signal(id)).toBe('granted');
  await expect.poll(delivered).toHaveLength(1);
  await page.evaluate(()=>phantom.privateAlerts.set({enabled:false,locked:false}));
  expect(await signal(id)).toBe('denied');
  await page.evaluate(async()=>{
    await phantom.privateAlerts.set({enabled:true,locked:false});
    const other=await phantom.profiles.create({name:'Other'});
    await phantom.profiles.switch(other.uuid);
  });
  expect((await page.evaluate(()=>phantom.privateAlerts.get())).enabled).toBe(false);
  expect(await delivered()).toHaveLength(1);
});

test('persistent profile can receive Discord alerts behind a PIN and keeps the VPN until a wipe',async()=>{
  test.skip(!process.env.RAM_TEST_ENGINE,'Requires the optional CyberGhost engine');
  const uuid = await page.evaluate(async()=>{
    const {uuid}=await phantom.profiles.active();
    if (!(await phantom.storage.remember(true)).ok) throw Error('Could not enable saved mode');
    await phantom.privateAlerts.set({enabled:true,locked:true});
    if (!(await phantom.pin.set(uuid,'4502')).ok) throw Error('PIN setup failed');
    return uuid;
  });
  await app.close();
  app = null;
  await launch();
  await fixture('persist:ram-'+uuid+'-default');
  await page.keyboard.type('4502');
  await expect(page.locator('#pinOverlay')).toBeHidden();
  expect(await page.evaluate(()=>phantom.privateAlerts.get())).toMatchObject({enabled:true,locked:true});
  const id = await visit();
  expect((await page.evaluate(()=>phantom.engine.connect('Germany'))).phase).toBe('connected');
  await page.evaluate(()=>phantom.security.lock());
  await expect(page.locator('#pinOverlay')).toBeVisible();
  expect((await page.evaluate(()=>phantom.engine.status())).phase).toBe('connected');
  expect(await signal(id)).toBe('granted');
  await expect.poll(delivered).toHaveLength(1);
  await expect(page.locator('#lockedAlert')).toBeVisible();
  await page.evaluate(()=>phantom.wipe.triggerNow());
  await expect(page.locator('#lockedAlert')).toBeHidden();
  expect((await page.evaluate(()=>phantom.engine.status())).phase).toBe('blocked');
});

test('locked alerts are off until selected, and enabling them does not authorize Finance',async()=>{
  await fixture();
  await fixture('ram-finance');
  await page.evaluate(async()=>{
    const {uuid}=await phantom.profiles.active();
    await phantom.pin.set(uuid,'4502');
    await phantom.privateAlerts.set({enabled:true,locked:false});
  });
  await page.click('[data-space=finance]');
  const finance = await visit();
  expect(await signal(finance)).not.toBe('granted');
  await page.click('#tabBarNewBtn');
  await page.click('[data-space=default]');
  const id = await visit();
  await page.evaluate(()=>phantom.security.lock());
  await expect(page.locator('#pinOverlay')).toBeVisible();
  await signal(id);
  await page.keyboard.type('4502');
  await expect(page.locator('#pinOverlay')).toBeHidden();
  expect(await delivered()).toHaveLength(0);
  await signal(id);
  await expect.poll(delivered).toHaveLength(1);
});

test('PIN lock ignores badge changes and redacts every actual page request',async()=>{
  await fixture();
  await page.evaluate(async()=>{
    const {uuid}=await phantom.profiles.active();
    await phantom.pin.set(uuid,'4502');
    await phantom.privateAlerts.set({enabled:true,locked:true});
  });
  const id = await visit();
  const title = value => app.evaluate(({webContents},{id,value})=>
    webContents.fromId(id).executeJavaScript('document.title='+JSON.stringify(value)),{id,value});
  await title('(3) Discord | Friends');
  await expect(page.locator('.tab.active')).toContainText('(3) Discord');
  await page.evaluate(()=>phantom.security.lock());
  await expect(page.locator('#pinOverlay')).toBeVisible();
  expect(await delivered()).toHaveLength(0);
  await title('(4) Discord | Private sender');
  await page.waitForTimeout(550);
  expect(await delivered()).toHaveLength(0);
  await signal(id);
  await expect(page.locator('#lockedAlert')).toBeVisible();
  await expect.poll(delivered).toHaveLength(1);
  await signal(id);
  await title('(4) Discord | Other');
  await title('Discord | Friends');
  await title('(1) Discord | Friends');
  await expect.poll(delivered).toHaveLength(2);
  expect((await delivered()).map(n=>n.body)).toEqual(Array(2).fill('You have a new notification.'));
});

test('artwork and tone can be mixed, survive restart and stay in the selected profile',async()=>{
  const personal = await page.evaluate(()=>phantom.profiles.active());
  await page.click('#btnSettings');
  await page.click('[data-section=notifications]');
  await expect(page.locator('#artOptions img')).toHaveCount(6);
  await expect(page.locator('#alertTone option')).toHaveCount(6);
  await page.check('#artOptions input[value=bloom]');
  await expect(page.locator('#alertPreview')).toHaveAttribute('data-art','bloom');
  await page.selectOption('#alertTone','nova');
  await expect(page.locator('#discordAlerts')).toBeEnabled();
  await expect(page.locator('#toneForSilent')).toBeDisabled();
  await expect(page.locator('#toneForSilent')).toBeChecked();
  await page.click('#discordAlerts + span');
  await expect(page.locator('#toneForSilent')).toBeEnabled();
  await page.click('#toneForSilent + span');
  await expect(page.locator('#toneForSilent')).toBeEnabled();
  await expect(page.locator('#toneForSilent')).not.toBeChecked();
  await page.click('#testPrivateAlert');
  const [sample] = await delivered();
  if (process.platform === 'darwin') expect(sample.sound).toBe('RamNova.wav');
  await page.click('#settingsBack');
  const other = await page.evaluate(async()=>{
    const other=await phantom.profiles.create({name:'Another'});
    await phantom.profiles.switch(other.uuid);
    return phantom.privateAlerts.get();
  });
  expect(other).toMatchObject({art:'tide',tone:'ripple',enabled:false,toneForSilent:true});
  const rejected = await page.evaluate(async owner=>{
    try { await phantom.privateAlerts.set({owner,enabled:true,locked:true,art:'dunes',tone:'signal'}); }
    catch { return true; }
  },personal.uuid);
  expect(rejected).toBe(true);
  await page.evaluate(async uuid=>{
    await phantom.privateAlerts.set({enabled:false,locked:false,art:'beacon',tone:'petal'});
    await phantom.profiles.switch(uuid);
    await phantom.privateAlerts.set({enabled:true,locked:true});
  },personal.uuid);
  await app.close();
  app=null;
  await launch();
  expect(await page.evaluate(()=>phantom.privateAlerts.get())).toMatchObject({art:'bloom',tone:'nova',enabled:true,toneForSilent:false});
  await fixture();
  const id = await visit();
  await signal(id);
  await expect(page.locator('#privateBanner')).toBeVisible();
  await expect(page.locator('#privateBanner img')).toHaveAttribute('src','src/assets/alerts/bloom.png');
  await page.evaluate(async()=>{
    const {uuid}=await phantom.profiles.active();
    await phantom.pin.set(uuid,'4502');
    phantom.security.lock();
  });
  await expect(page.locator('#pinOverlay')).toBeVisible();
  await expect(page.locator('#privateBanner')).toBeHidden();
  await signal(id);
  await expect(page.locator('#lockedAlert')).toBeVisible();
  await expect(page.locator('#lockedAlert img')).toHaveAttribute('src','src/assets/alerts/bloom.png');
  await expect(page.locator('#lockedAlert')).not.toContainText(personal.name);
  await expect.poll(delivered).toHaveLength(2);
  if (process.platform === 'darwin') expect((await delivered())[1].sound).toBe('RamNova.wav');
});

test('only built-in assets can be used, and each is present in the app',async()=>{
  const state = await page.evaluate(()=>phantom.privateAlerts.get());
  for(const invalid of [{art:'../../bad'},{tone:'custom.wav'},{tone:['nova']},{toneForSilent:'yes'}]) {
    expect(await page.evaluate(async value=>{
      try { await phantom.privateAlerts.set({enabled:false,locked:false,...value}); }
      catch { return true; }
    },invalid)).toBe(true);
  }
  const sizes = await app.evaluate(({app,nativeImage},arts)=>arts.map(id=>
    nativeImage.createFromPath(app.getAppPath()+'/src/assets/alerts/'+id+'.png').getSize()),state.artworks);
  for (const size of sizes) expect(size).toEqual({width:512,height:512});
  if(process.platform==='darwin') {
    for(const tone of state.tones) {
      await page.evaluate(async tone=>{
        await phantom.privateAlerts.set({enabled:false,locked:false,tone});
        await phantom.privateAlerts.test();
      },tone);
    }
    const files = (await delivered()).map(item=>item.sound);
    expect(new Set(files).size).toBe(6);
    for (const file of files) {
      const original = fs.readFileSync(path.resolve(__dirname,'../../build',file));
      expect(original.readUInt32LE(40)/original.readUInt32LE(28)).toBe(3);
      if(process.env.RAM_TEST_EXE) {
        const resources = await app.evaluate(()=>process.resourcesPath);
        expect(fs.readFileSync(path.join(resources,file)).equals(original)).toBe(true);
      }
    }
  }
});

test('illustrated pop-up plays the profile sound once and respects the PIN and Panic',async()=>{
  test.skip(process.platform!=='darwin','Mac desktop card');
  await fixture();
  await page.click('#btnSettings');
  await page.click('[data-section=notifications]');
  await page.click('#illustratedAlerts + span');
  await expect.poll(()=>page.evaluate(async()=>(await phantom.privateAlerts.get()).illustrated)).toBe(true);
  await page.evaluate(()=>phantom.privateAlerts.set({enabled:true,locked:true,art:'orbit',tone:'nova'}));
  await page.click('#settingsBack');
  const id=await visit();
  await page.evaluate(async()=>{
    const {uuid}=await phantom.profiles.active();
    await phantom.pin.set(uuid,'4502');
    phantom.security.lock();
  });
  await expect(page.locator('#pinOverlay')).toBeVisible();
  const pop = async()=>{
    const ready = app.waitForEvent('window',{timeout:5000});
    await signal(id);
    const popup = await ready;
    await expect(popup.locator('#card')).toHaveAttribute('data-art','orbit');
    await expect(popup.locator('#body')).toHaveText('You have a new notification.');
    await expect.poll(()=>popup.evaluate(()=>document.querySelector('audio').currentTime)).toBeGreaterThan(0);
    expect(await popup.evaluate(()=>document.querySelector('audio').currentSrc)).toMatch(/RamNova\.wav$/);
    expect(await popup.evaluate(()=>typeof window.phantom)).toBe('undefined');
    expect(await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().some(w=>
      w.webContents.getURL().endsWith('/alert.html') && w.isVisible() && w.isAlwaysOnTop() && !w.isFocused()))).toBe(true);
    expect(await delivered()).toHaveLength(0);
    return popup;
  };
  const first = await pop();
  await signal(id);
  await expect.poll(()=>first.evaluate(()=>document.querySelector('audio').currentTime)).toBeGreaterThan(.3);
  expect(await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().length)).toBe(2);
  await first.click('#dismiss');
  await expect.poll(()=>first.isClosed()).toBe(true);
  const second = await pop();
  await second.click('#card');
  await expect.poll(()=>second.isClosed()).toBe(true);
  await expect(page.locator('#pinOverlay')).toBeVisible();
  const third = await pop();
  await page.evaluate(()=>phantom.privacy.panic());
  await expect.poll(()=>third.isClosed()).toBe(true);
  await expect(page.locator('#lockedAlert')).toBeHidden();
});

test('Mac screen lock falls back to Notification Center and unlock restores the card',async()=>{
  test.skip(process.platform!=='darwin','Mac desktop card');
  await page.evaluate(()=>phantom.privateAlerts.set({enabled:true,locked:true,illustrated:true}));
  // The synthetic power events affect only this test process.
  await app.evaluate(({powerMonitor})=>powerMonitor.emit('lock-screen'));
  await page.evaluate(()=>phantom.privateAlerts.test());
  await expect.poll(delivered).toHaveLength(1);
  expect(app.windows().filter(win=>win.url().endsWith('/alert.html'))).toHaveLength(0);
  await app.evaluate(({powerMonitor})=>powerMonitor.emit('unlock-screen'));
  const next=app.waitForEvent('window',{timeout:5000});
  await page.evaluate(()=>phantom.privateAlerts.test());
  const popup=await next;
  await expect(popup.locator('#card')).toBeVisible();
  await expect(popup.locator('#body')).toHaveText('This is a test notification.');
  expect(await delivered()).toHaveLength(1);
  await page.evaluate(()=>phantom.privateAlerts.set({enabled:true,locked:true,illustrated:false}));
  await expect.poll(()=>popup.isClosed()).toBe(true);
});

async function titleOfDiscord(id, value) {
  await app.evaluate(({webContents},{id,value})=>
    webContents.fromId(id).executeJavaScript('document.title='+JSON.stringify(value)),{id,value});
}
test('enabling on an open Friends tab shows a count and a detailed alert, then clears on lock',async()=>{
  test.skip(process.platform!=='darwin','Mac desktop card');
  await fixture();
  const id=await visit();
  await titleOfDiscord(id,'Discord | Friends');
  await expect(page.locator('#discordBell')).toHaveText('Alerts off');
  await page.click('#discordBell');
  await expect(page.locator('#discordStatus')).toContainText('off for this profile');
  await page.click('#illustratedAlerts + span');
  await expect(page.locator('#discordAlerts')).toBeEnabled();
  await page.click('#discordAlerts + span');
  await expect(page.locator('#discordStatus')).toContainText('open Discord tab');
  await expect(page.locator('#previewAlerts')).toBeChecked();
  await page.click('#discordLocked + span');
  await expect(page.locator('#discordLocked')).toBeEnabled();
  await page.click('#settingsBack');
  await expect(page.locator('#discordBell')).toHaveText('Alerts on');
  await titleOfDiscord(id,'(4) Discord | Friends');
  await page.waitForTimeout(650);
  expect(app.windows().filter(win=>win.url().endsWith('/alert.html'))).toHaveLength(0);
  const opening = app.waitForEvent('window',{timeout:5000});
  await app.evaluate(({webContents},id)=>webContents.fromId(id).executeJavaScript(
    "void new Notification('')"),id);
  const card=await opening;
  await expect(card.locator('#source')).toHaveText('Discord');
  await expect(card.locator('#body')).toHaveText('4 unread');
  if (process.env.RAM_PREVIEW_DIR) await card.screenshot({path:path.join(process.env.RAM_PREVIEW_DIR,'count.png'),omitBackground:true});
  await titleOfDiscord(id,'(5) Discord | Friends');
  expect(await signal(id)).toBe('granted');
  await expect(card.locator('#body')).toHaveText('Private sender');
  await expect(card.locator('#detail')).toHaveText('Sensitive content');
  await page.waitForTimeout(550);
  await expect(card.locator('#detail')).toHaveText('Sensitive content');
  expect(await delivered()).toHaveLength(0);
  await app.evaluate(({webContents},id)=>webContents.fromId(id).executeJavaScript(
    "void new Notification('Alex', {body:'Are you free for a call later?'})"),id);
  await expect(card.locator('#body')).toHaveText('Alex');
  await expect(card.locator('#detail')).toHaveText('Are you free for a call later?');
  if (process.env.RAM_PREVIEW_DIR) await card.screenshot({path:path.join(process.env.RAM_PREVIEW_DIR,'preview.png'),omitBackground:true});
  await page.evaluate(async()=>{
    const {uuid}=await phantom.profiles.active();
    await phantom.pin.set(uuid,'4502');
    phantom.security.lock();
  });
  await expect.poll(()=>card.isClosed()).toBe(true);
  await expect(page.locator('#pinOverlay')).toBeVisible();
  const next=app.waitForEvent('window',{timeout:5000});
  await signal(id);
  const locked=await next;
  await expect(locked.locator('#body')).toHaveText('You have a new notification.');
  await expect(locked.locator('body')).not.toContainText(/Private sender|Sensitive content|Discord/);
});

test('unlocked page notifications take precedence, native history and disabled previews omit private text',async()=>{
  await fixture();
  await page.evaluate(()=>phantom.privateAlerts.set({enabled:true,locked:false}));
  const id=await visit();
  await titleOfDiscord(id,'Discord | Friends');
  await signal(id);
  await expect(page.locator('#privateBanner')).toContainText('Private sender');
  await expect(page.locator('#privateBanner')).toContainText('Sensitive content');
  await titleOfDiscord(id,'(1) Discord | Friends');
  await page.waitForTimeout(550);
  expect(await delivered()).toHaveLength(1);
  expect(JSON.stringify(await delivered())).not.toMatch(/Private sender|Sensitive content/);
  await page.evaluate(()=>phantom.privateAlerts.set({enabled:true,locked:false,previews:false}));
  await signal(id);
  await expect(page.locator('#privateBanner')).toHaveText(/You have a new notification/);
  await expect(page.locator('#privateBanner')).not.toContainText(/Private sender|Sensitive content/);
});

test('Discord permissions follow opt-in, revocation and re-enabling on a live document',async()=>{
  await fixture();
  const id=await visit();
  const check=()=>app.evaluate(({webContents},id)=>webContents.fromId(id).executeJavaScript(`
    (async()=>{
      const status=await navigator.permissions.query({name:'notifications'});
      const camera=await navigator.permissions.query({name:'camera'});
      return [Notification.permission,status.state,status instanceof PermissionStatus,camera.state];
    })()`),id);
  const initial=await check();
  expect(initial[0]).not.toBe('granted');
  for (const enabled of [true,false,true]) {
    await page.evaluate(enabled=>phantom.privateAlerts.set({enabled,locked:false}),enabled);
    const state=enabled?'granted':'denied';
    await expect.poll(check).toEqual([state,state,true,initial[3]]);
  }
  expect(await delivered()).toHaveLength(0);
});

test('server notifications preserve channel context and silence across both page APIs',async()=>{
  await fixture();
  await page.evaluate(()=>phantom.privateAlerts.set({enabled:true,locked:false,toneForSilent:false}));
  const id=await visit();
  await titleOfDiscord(id,'(80) Discord | #muted');
  await page.waitForTimeout(600);
  expect(await delivered()).toHaveLength(0);
  await app.evaluate(({webContents},id)=>webContents.fromId(id).executeJavaScript(
    "ServiceWorkerRegistration.prototype.showNotification('Alex (#team, Guild)',{body:'Hello',silent:true})"),id);
  await expect(page.locator('#privateBanner')).toContainText('Alex (#team, Guild)');
  await expect.poll(delivered).toHaveLength(1);
  expect((await delivered())[0].silent).toBe(true);
  await titleOfDiscord(id,'(81) Discord | #muted');
  await signal(id);
  await signal(id);
  await page.waitForTimeout(600);
  expect((await delivered()).map(item=>item.silent)).toEqual([true,false,false]);
});

test('a silent illustrated notification is visible without starting audio',async()=>{
  test.skip(process.platform!=='darwin','Mac desktop card');
  await fixture();
  await page.evaluate(()=>phantom.privateAlerts.set({enabled:true,locked:false,toneForSilent:false,illustrated:true}));
  const id=await visit();
  const opening=app.waitForEvent('window',{timeout:5000});
  await app.evaluate(({webContents},id)=>webContents.fromId(id).executeJavaScript(
    "void new Notification('Alex (#team)',{body:'Quiet',silent:true})"),id);
  const card=await opening;
  await expect(card.locator('#detail')).toHaveText('Quiet');
  await card.waitForTimeout(500);
  expect(await card.evaluate(()=>document.querySelector('audio').currentTime)).toBe(0);
  await signal(id);
  await expect.poll(()=>card.evaluate(()=>document.querySelector('audio').currentTime)).toBeGreaterThan(0);
});

test('Discord’s silent server banner plays the chosen tone by default, including behind the PIN',async()=>{
  test.skip(process.platform!=='darwin','Mac desktop card');
  await fixture();
  await page.evaluate(async()=>{
    const {uuid}=await phantom.profiles.active();
    await phantom.pin.set(uuid,'4502');
    await phantom.privateAlerts.set({enabled:true,locked:true,illustrated:true,tone:'nova'});
  });
  const id=await visit();
  for (const locked of [false,true]) {
    if (locked) {
      await page.evaluate(()=>phantom.security.lock());
      await expect(page.locator('#pinOverlay')).toBeVisible();
    }
    await titleOfDiscord(id,locked?'(7) Discord | #muted':'(6) Discord | #elsewhere');
    await page.waitForTimeout(550);
    expect(app.windows().filter(win=>win.url().endsWith('/alert.html'))).toHaveLength(0);
    const opening=app.waitForEvent('window',{timeout:5000});
    await app.evaluate(({webContents},id)=>webContents.fromId(id).executeJavaScript(
      "void new Notification('Alex (#team, Guild)',{body:'Hello',silent:true})"),id);
    const card=await opening;
    await expect(card.locator('#body')).toHaveText(locked?'You have a new notification.':'Alex (#team, Guild)');
    if (locked) await expect(card.locator('body')).not.toContainText(/Alex|Guild|Hello/);
    else await expect(card.locator('#detail')).toHaveText('Hello');
    await expect.poll(()=>card.evaluate(()=>document.querySelector('audio').ended),{timeout:6000}).toBe(true);
    expect(await card.evaluate(()=>document.querySelector('audio').currentSrc)).toMatch(/RamNova\.wav$/);
    await card.click('#dismiss');
    await expect.poll(()=>card.isClosed()).toBe(true);
  }
  expect(await delivered()).toHaveLength(0);
});
