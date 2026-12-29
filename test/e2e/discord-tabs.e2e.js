'use strict';
const {test,expect}=require('@playwright/test');
const {_electron:electron}=require('playwright');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const names=['default','work','social','research'];

test('four Discord tabs reuse isolated sessions and deliver independent page alerts',async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ram-discord-tabs-'));
  const exe=process.env.RAM_TEST_EXE;
  let app;
  try {
    app=await electron.launch({
      ...(exe?{executablePath:exe}:{}),
      args:[...(exe?[]:[path.resolve(__dirname,'../..')]),'--use-mock-keychain','--mute-audio'],
      env:{...process.env,NODE_ENV:'test',RAM_USER_DATA:dir,RAM_REQUIRE_VPN:'0',RAM_PROXY_URL:'',PHANTOM_PROXY_URL:''}
    });
    const page=await app.firstWindow();
    await expect(page.locator('.tab.active')).toBeVisible();
    await app.evaluate(({dialog,Notification})=>{
      dialog.showMessageBox=async()=>({response:1});
      globalThis.notices=[];
      Notification.prototype.show=function(){notices.push(this);};
      Notification.removeGroup=()=>{};
    });
    const uuid=await page.evaluate(async()=>{
      if (!(await phantom.storage.remember(true)).ok) throw Error('No persistence');
      await phantom.privateAlerts.set({enabled:true,locked:true,illustrated:false});
      return (await phantom.profiles.active()).uuid;
    });
    await app.evaluate(({session},{uuid,names})=>{
      for (const name of names) {
        const isolated=session.fromPartition('persist:ram-'+uuid+'-'+name);
        isolated.protocol.handle('https',()=>new Response('<title>Test Discord</title><body>Fixture</body>',{headers:{'content-type':'text/html'}}));
      }
    },{uuid,names});
    const open=()=>app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].webContents.send('menu:discord-tabs'));
    await open();
    await expect(page.locator('.discord-container')).toHaveText(['Default','Work','Social','Research']);
    await expect(page.locator('.tab .title')).toHaveText(Array(4).fill('Test Discord'));
    await open();
    await expect(page.locator('.tab')).toHaveCount(4);
    const check=await app.evaluate(async({session,webContents},{uuid,names})=>{
      const pages=webContents.getAllWebContents().filter(w=>w.getURL()==='https://discord.com/app');
      const isolated=names.map(n=>pages.find(w=>w.session===session.fromPartition('persist:ram-'+uuid+'-'+n)));
      for (let i=0;i<isolated.length;i++) await isolated[i].executeJavaScript('localStorage.setItem("demo",'+i+')');
      return Promise.all(isolated.map(w=>w.executeJavaScript('localStorage.getItem("demo")')));
    },{uuid,names});
    expect(check).toEqual(['0','1','2','3']);
    await app.evaluate(async({webContents})=>{
      for (const w of webContents.getAllWebContents().filter(w=>w.getURL()==='https://discord.com/app')) {
        await w.executeJavaScript('void new Notification("Test site",{body:"Sample message",silent:true})');
      }
    });
    await expect.poll(()=>app.evaluate(()=>notices.length)).toBe(4);
    expect(await app.evaluate(()=>notices.every(n=>!n.silent))).toBe(true);
    if (process.env.RAM_FOUR_PREVIEW) await page.screenshot({path:process.env.RAM_FOUR_PREVIEW});
  }finally{
    await app?.close();
    fs.rmSync(dir,{recursive:true,force:true});
  }
});

test('RAM Browser restores 20 isolated sessions, routes notifications and wipes them',async()=>{
  test.skip(!process.env.RAM_DISCORD_EXE,'Run with the dedicated workspace executable');
  test.setTimeout(90000);
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ram-twenty-test-'));
  let app,page;
  async function openSlot(id) {
    await page.click('#openInbox');
    await page.click('#showEditor');
    await page.selectOption('#editSlot',id);
    await page.click('#openSlot');
    await expect(page.locator('#inboxShade')).toBeHidden();
  }
  async function launch(unlock=false,detached=false){
    app=await electron.launch({
      executablePath:process.env.RAM_DISCORD_EXE,
      args:['--use-mock-keychain','--mute-audio','--host-resolver-rules=MAP * ~NOTFOUND'],
      env:{...process.env,NODE_ENV:'test',RAM_USER_DATA:dir,RAM_REQUIRE_VPN:'0',RAM_PROXY_URL:'',PHANTOM_PROXY_URL:''}
    });
    page=await app.firstWindow();
    const shells=()=>app.windows().filter(w=>w.url().endsWith('/phantom-browser-ui.html'));
    if (unlock) {
      await expect(page.locator('#pinOverlay')).toBeVisible();
      expect(shells()).toHaveLength(1);
      expect(await page.evaluate(async()=>phantom.discord.openSlot((await phantom.profiles.active()).uuid,'research5'))).toBe(false);
      await page.keyboard.type('8463');
      await expect(page.locator('#pinOverlay')).toBeHidden();
    }
    await expect(page.locator('.account-tab')).toHaveCount(detached ? 19 : 20);
    await expect.poll(()=>shells().length).toBe(detached ? 2 : 1);
    const other=shells().find(w=>w!==page);
    if (detached) {
      await expect(page.locator('.tab')).toHaveCount(21);
      await expect(other.locator('.tab')).toHaveCount(1);
      await expect(other.locator('.tab.active .discord-container')).toHaveText('R5');
      await expect(other).toHaveTitle('RAM Browser · Window 2');
    }
    expect(await app.evaluate(({app})=>app.getName())).toBe('RAM Browser');
    await expect(page).toHaveTitle('RAM Browser');
    await expect(page.locator('.s-version')).toHaveText('RAM Browser · '+require('../../package.json').version);
    expect(await page.evaluate(()=>document.body.innerText.includes('RAM Discord'))).toBe(false);
    await expect(page.locator('#storageChip')).toHaveText('Persistent');
    const uuid=await page.evaluate(async()=>(await phantom.profiles.active()).uuid);
    const slots=await page.evaluate(()=>phantom.tabs.discordSlots());
    expect(await page.locator('.account-tab .discord-container').allTextContents()).toEqual(slots.slice(0,detached?19:20).map(s=>s.short));
    await app.evaluate(({session,webContents,Notification},{uuid,slots})=>{
      globalThis.notices=[];
      Notification.prototype.show=function(){notices.push(this);};
      Notification.removeGroup=()=>{};
      globalThis.jars=slots.map(s=>session.fromPartition('persist:ram-'+uuid+'-'+s.id));
      for(const jar of jars) jar.protocol.handle('https',()=>new Response('<title>Test Discord</title><body>Fixture</body>',{headers:{'content-type':'text/html'}}));
      globalThis.pages=()=>jars.map(store=>webContents.getAllWebContents().find(w=>w.session===store));
      for(const wc of pages()) if(wc)wc.loadURL('https://discord.com/app').catch(()=>{});
    },{uuid,slots});
    await page.evaluate(()=>{for(const t of tabs.values()) if(t.deferred) navigateTab(t,t.url,false);});
    await expect.poll(()=>app.evaluate(()=>pages().filter(w=>w?.getTitle()==='Test Discord').length),{timeout:20000}).toBe(20);
    expect(await app.evaluate(()=>new Set(pages().map(w=>w.session)).size)).toBe(20);
    return other;
  }
  try {
    await launch();
    expect((await page.evaluate(()=>phantom.privateAlerts.get())).enabled).toBe(true);
    await app.evaluate(()=>Promise.all(pages().map((wc,i)=>wc.executeJavaScript('localStorage.setItem("demo",'+i+')'))));
    await page.evaluate(async()=>phantom.privateAlerts.set({enabled:true,locked:false,illustrated:false}));
    // Only a focused, visible tab counts as seen. Background windows correctly
    // badge all twenty tabs, including the selected one.
    const shell=await app.browserWindow(page);
    await shell.evaluate(win=>{win.show();win.focus();});
    await expect.poll(()=>shell.evaluate(win=>win.isFocused())).toBe(true);
    await app.evaluate(()=>Promise.all(pages().map(w=>w.executeJavaScript('void new Notification("Demo",{body:"Sample",silent:true})'))));
    await expect.poll(()=>app.evaluate(()=>notices.length)).toBe(20);
    await expect(page.locator('.tab[data-alert]')).toHaveCount(19);
    const badge=i=>page.locator('.account-tab').nth(i).locator('.tab-unread');
    await expect(badge(1)).toHaveText('1');
    await app.evaluate(()=>pages()[1].executeJavaScript('void new Notification("Second",{body:"Sample",silent:true})'));
    await expect(badge(1)).toHaveText('2');
    await app.evaluate(()=>pages()[2].executeJavaScript('document.title="(157) Discord | Friends"'));
    await expect(badge(2)).toHaveText('99+');
    await expect(page.locator('.account-tab').nth(2)).toHaveAttribute('aria-label',/157 unread on Discord/);
    // OS alerts are capped at 20 per burst. History covers every request,
    // including the second notification, and excludes title-only activity.
    expect(await page.evaluate(async()=>(await phantom.discord.inbox()).length)).toBe(21);

    await page.locator('.tab').nth(19).click();
    await expect(page.locator('#addressContainer')).toHaveText('Research 5');
    await expect(page.locator('.tab[data-alert]')).toHaveCount(18);
    await expect(badge(19)).toHaveCount(0);
    await expect(badge(1)).toHaveText('2');
    if (process.env.RAM_TWENTY_PREVIEW) {
      await expect(page.locator('#privateBanner')).toBeHidden();
      await page.screenshot({path:process.env.RAM_TWENTY_PREVIEW,clip:{x:0,y:0,width:page.viewportSize()?.width || await page.evaluate(()=>innerWidth),height:90}});
    }
    await page.locator('.account-tab').nth(2).click();
    await expect(badge(2)).toHaveText('99+');
    await app.evaluate(()=>pages()[2].executeJavaScript('document.title="Discord | Friends"'));
    await expect(badge(2)).toHaveCount(0);
    // Add two ordinary tabs and move one account out of a crowded window.
    // Track the live renderer identities as well as the saved values.
    const original=await app.evaluate(()=>pages().map(w=>w.id));
    const previous=await page.evaluate(async()=>{
      createTab({useHome:false,active:false});
      createTab({useHome:false,active:false});
      return (await phantom.discord.inbox()).find(item=>item.source.endsWith('R5')).id;
    });
    const main=await app.browserWindow(page);
    await main.evaluate(win=>win.setBounds({x:50,y:80,width:770,height:500}));
    const r5=page.locator('.account-tab').nth(19);
    await r5.scrollIntoViewIfNeeded();
    await r5.click({button:'right'});
    const opened=app.waitForEvent('window');
    await page.locator('#ctxMoveWindow').click();
    const child=await opened;
    await expect(child.locator('.discord-container')).toHaveText('R5');
    await expect(page.locator('.tab')).toHaveCount(21);
    expect(await app.evaluate(()=>pages().map(w=>w.id))).toEqual(original);
    await app.evaluate(({Menu})=>Menu.getApplicationMenu().items.find(i=>i.label==='File')
      .submenu.items.find(i=>i.label==='Open 20 Discord Tabs').click());
    await expect(page.locator('.tab.active .discord-container')).toHaveText('D1');
    await expect(page.locator('.account-tab')).toHaveCount(19);
    await child.evaluate(()=>createTab({useHome:false}));
    await openSlot('research5');
    await expect(child.locator('.tab.active .discord-container')).toHaveText('R5');
    await expect(page.locator('.account-tab')).toHaveCount(19);
    expect(await app.evaluate(()=>pages().map(w=>w.id))).toEqual(original);
    await child.locator('.tab').last().click();
    expect(await page.evaluate(id=>phantom.discord.inbox('open',id),previous)).toBe(true);
    await expect(child.locator('.tab.active .discord-container')).toHaveText('R5');
    await app.evaluate(()=>pages()[19].executeJavaScript('void new Notification("Moved",{body:"Sample",silent:true})'));
    await expect.poll(()=>page.evaluate(async()=>(await phantom.discord.inbox())[0].source)).toBe('Window 2 · R5');
    await child.evaluate(()=>closeTab([...tabs.keys()][1]));
    const extra=await app.browserWindow(child);
    await extra.evaluate(win=>win.setBounds({x:160,y:220,width:610,height:450}));
    const b=await child.locator('.account-tab').boundingBox();
    const dest=await main.evaluate(win=>win.getContentBounds());
    const from=await extra.evaluate(win=>win.getContentBounds());
    await child.mouse.move(b.x+16,b.y+18);
    await child.mouse.down();
    await child.mouse.move(dest.x+300-from.x,dest.y+20-from.y,{steps:8});
    await child.mouse.up();
    await expect(page.locator('.tab')).toHaveCount(22);
    await expect.poll(()=>child.isClosed()).toBe(true);
    expect(await app.evaluate(()=>pages().map(w=>w.id))).toEqual(original);
    const pin=await page.evaluate(async()=>phantom.pin.set((await phantom.profiles.active()).uuid,'8463'));
    expect(pin.ok).toBe(true);
    // Quit normally with both windows open. Repeat without touching either
    // window to verify that startup snapshots retain the original grouping.
    const again=app.waitForEvent('window');
    await page.locator('.account-tab').last().click({button:'right'});
    await page.locator('#ctxMoveWindow').click();
    await expect((await again).locator('.discord-container')).toHaveText('R5');
    const states=()=>app.evaluate(()=>Promise.all(pages().map(w=>w.executeJavaScript('localStorage.getItem("demo")'))));
    for (let i=0;i<2;i++) {
      await app.close();app=null;
      const restored=await launch(true,true);
      expect(await states()).toEqual(Array.from({length:20},(_,i)=>String(i)));
      if (i===1) {
        await app.evaluate(()=>pages()[19].executeJavaScript('void new Notification("Restored",{body:"Sample",silent:true})'));
        await expect.poll(()=>page.evaluate(async()=>(await phantom.discord.inbox())[0]?.source)).toBe('Window 2 · R5');
        await restored.locator('.tab').click({button:'right'});
        await restored.locator('#ctxMoveBack').click();
        await expect.poll(()=>restored.isClosed()).toBe(true);
      }
    }
    await page.evaluate(()=>{for(const t of [...tabs.values()]) if(!t.url)closeTab(t.id);});
    await expect(page.locator('.account-tab')).toHaveCount(20);
    await app.close();app=null;
    await launch(true);
    expect(await states()).toEqual(Array.from({length:20},(_,i)=>String(i)));
    await page.evaluate(()=>closeTab([...tabs.values()].find(t=>t.container==='work3').id));
    await expect(page.locator('.account-tab')).toHaveCount(19);
    await openSlot('work3');
    await expect(page.locator('.account-tab.active .discord-container')).toHaveText('W3');
    await expect(page.locator('.account-tab.active')).toBeInViewport();
    await expect.poll(()=>app.evaluate(()=>pages()[7]?.getTitle())).toBe('Test Discord');
    expect(await states()).toEqual(Array.from({length:20},(_,i)=>String(i)));
    await openSlot('work3');
    await expect(page.locator('.account-tab')).toHaveCount(20);
    await page.evaluate(()=>phantom.wipe.container('work3'));
    await expect(page.locator('.tab')).toHaveCount(19);
    await page.evaluate(()=>phantom.privacy.panic());
    await expect(page.locator('.tab')).toHaveCount(1);
    expect(await app.evaluate(()=>pages().filter(Boolean).length)).toBe(0);
  }finally{
    await app?.close();
    fs.rmSync(dir,{recursive:true,force:true});
  }
});
