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
  async function launch(){
    app=await electron.launch({
      executablePath:process.env.RAM_DISCORD_EXE,
      args:['--use-mock-keychain','--mute-audio','--host-resolver-rules=MAP * ~NOTFOUND'],
      env:{...process.env,NODE_ENV:'test',RAM_USER_DATA:dir,RAM_REQUIRE_VPN:'0',RAM_PROXY_URL:'',PHANTOM_PROXY_URL:''}
    });
    page=await app.firstWindow();
    await expect(page.locator('.account-tab')).toHaveCount(20);
    expect(await app.evaluate(({app})=>app.getName())).toBe('RAM Browser');
    await expect(page).toHaveTitle('RAM Browser');
    await expect(page.locator('.s-version')).toHaveText('RAM Browser · '+require('../../package.json').version);
    expect(await page.evaluate(()=>document.body.innerText.includes('RAM Discord'))).toBe(false);
    await expect(page.locator('#storageChip')).toHaveText('Persistent');
    const uuid=await page.evaluate(async()=>(await phantom.profiles.active()).uuid);
    const slots=await page.evaluate(()=>phantom.tabs.discordSlots());
    expect(await page.locator('.discord-container').allTextContents()).toEqual(slots.map(s=>s.short));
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
  }
  try {
    await launch();
    expect((await page.evaluate(()=>phantom.privateAlerts.get())).enabled).toBe(true);
    await app.evaluate(()=>Promise.all(pages().map((wc,i)=>wc.executeJavaScript('localStorage.setItem("demo",'+i+')'))));
    await page.evaluate(async()=>phantom.privateAlerts.set({enabled:true,locked:false,illustrated:false}));
    // Only a focused, visible tab counts as seen. Background windows correctly
    // badge all twenty tabs, including the selected one.
    const shell=await app.browserWindow(page);
    await shell.evaluate(win=>win.focus());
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
    await app.close();app=null;
    await launch();
    const states=()=>app.evaluate(()=>Promise.all(pages().map(w=>w.executeJavaScript('localStorage.getItem("demo")'))));
    expect(await states()).toEqual(Array.from({length:20},(_,i)=>String(i)));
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
