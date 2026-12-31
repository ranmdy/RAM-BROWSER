'use strict';
const {test,expect}=require('@playwright/test');
const {_electron:electron}=require('playwright');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');

// All twenty sessions are offline fixtures. The explicitly requested desktop
// demonstration uses the real Notification Center and sound for two cards only.
test('split and merge 20 sessions, route bursts and retain missed alerts',async()=>{
  test.skip(!process.env.RAM_DISCORD_EXE,'Requires the packaged Discord workspace');
  test.setTimeout(160000);
  const demo=process.env.RAM_ALERT_DEMO==='1';
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ram-inbox-'));
  let app,primary,shells;
  const cards=()=>app.windows().filter(w=>w.url().endsWith('/alert.html'));
  async function launch(n,unlock=false) {
    app=await electron.launch({
      executablePath:process.env.RAM_DISCORD_EXE,
      args:['--use-mock-keychain',...demo?[]:['--mute-audio'],'--host-resolver-rules=MAP * ~NOTFOUND'],
      env:{...process.env,NODE_ENV:'test',RAM_USER_DATA:dir,RAM_REQUIRE_VPN:'0',RAM_PROXY_URL:'',PHANTOM_PROXY_URL:''}
    });
    if (unlock) {
      const first=await app.firstWindow();
      await expect(first.locator('#pinOverlay')).toBeVisible();
      expect(await first.evaluate(()=>phantom.discord.workspace())).toBeNull();
      await first.keyboard.type('4502');
      await expect(first.locator('#pinOverlay')).toBeHidden();
    }
    await expect.poll(()=>app.windows().filter(w=>w.url().endsWith('/phantom-browser-ui.html')).length,{timeout:12000}).toBe(n);
    shells=app.windows().filter(w=>w.url().endsWith('/phantom-browser-ui.html'));
    for (const page of shells) await expect(page.locator('.account-tab')).toHaveCount(20/n);
    const indexed=await Promise.all(shells.map(async page=>[await page.evaluate(()=>workspace.index),page]));
    shells=indexed.sort(([a],[b])=>a-b).map(pair=>pair[1]);
    primary=shells[0];
    const uuid=await primary.evaluate(async()=>(await phantom.profiles.active()).uuid);
    const slots=await primary.evaluate(()=>phantom.tabs.discordSlots());
    await app.evaluate(({session,webContents,Notification},{uuid,slots,demo})=>{
      globalThis.notices=[];
      if (!demo) {
        Notification.prototype.show=function(){notices.push(this);};
        Notification.removeGroup=()=>{};
      }
      const jars=slots.map(s=>session.fromPartition('persist:ram-'+uuid+'-'+s.id));
      for(const jar of jars) jar.protocol.handle('https',()=>new Response('<title>Discord demo</title><body style="margin:0;background:#171e22;color:#8cd2bb;font:18px system-ui;display:grid;place-content:center;height:100vh">Offline notification test · No sign-in needed</body>',{headers:{'content-type':'text/html;charset=utf-8'}}));
      globalThis.pages=()=>jars.map(store=>webContents.getAllWebContents().find(w=>w.session===store));
      for(const wc of pages()) if(wc)wc.loadURL('https://discord.com/app').catch(()=>{});
    },{uuid,slots,demo});
    for (const page of shells) await page.evaluate(()=>{for(const t of tabs.values()) if(t.deferred) navigateTab(t,t.url,false);});
    await expect.poll(()=>app.evaluate(()=>pages().filter(w=>w?.getTitle()==='Discord demo').length),{timeout:20000}).toBe(20);
    expect(await app.evaluate(()=>pages().every(w=>!w.getBackgroundThrottling()))).toBe(true);
    const values=await app.evaluate(()=>Promise.all(pages().map(w=>w.executeJavaScript('localStorage.getItem("demo")'))));
    if (n===4 || unlock) expect(values).toEqual(Array.from({length:20},(_,i)=>String(i)));
    else await app.evaluate(()=>Promise.all(pages().map((wc,i)=>wc.executeJavaScript('localStorage.setItem("demo",'+i+')'))));
    console.log('Independent sessions ready',n,20);
  }
  const burst=indices=>app.evaluate((_,ids)=>Promise.all(ids.map(i=>pages()[i].executeJavaScript(
    'void new Notification('+JSON.stringify(i===1?'Avery · Test':i===17?'Morgan · Test':'Test '+(i+1))+',{body:'+
    JSON.stringify(i===1?'First sample message':i===17?'Second sample message':'Simultaneous event '+(i+1))+'})'
  ))),indices);
  async function edit(index,name,art,tone) {
    await primary.locator('.account-tab').nth(index).click({button:'right'});
    await primary.click('#ctxCustomize');
    await primary.fill('#slotName',name);
    await primary.selectOption('#slotArt',art);
    await primary.selectOption('#slotTone',tone);
    await primary.click('#saveSlot');
    await expect(primary.locator('#slotFeedback')).toHaveText(/Saved/);
    await primary.click('#closeInbox');
    await expect(primary.locator('.discord-container').nth(index)).toHaveText(name);
  }
  async function layout(split) {
    await primary.click('#openInbox');
    await primary.click('#showEditor');
    await primary.selectOption('#workspaceLayout',split?'split':'single');
    await expect(primary.locator('#layoutNote')).toHaveText(/Quit and reopen/);
    await primary.click('#closeInbox');
  }
  async function pair(n) {
    const expected=['Window 1 · Tab A','Window '+n+' · Tab Z'];
    await burst([1,17]);
    await expect.poll(()=>cards().length).toBe(2);
    for(const card of cards()) await expect(card.locator('#card')).toBeVisible();
    expect((await Promise.all(cards().map(w=>w.locator('#source').textContent()))).sort()).toEqual(expected);
    expect((await Promise.all(cards().map(w=>w.locator('#card').getAttribute('data-art')))).sort()).toEqual(['grove','orbit']);
    const rows=await primary.evaluate(()=>phantom.discord.inbox());
    expect(rows.map(r=>r.source).sort()).toEqual(expected);
    if (demo) {
      const history=async()=>app.evaluate(async({Notification},expected)=>{
        const all=await Notification.getHistory();
        return all.filter(r=>r.groupId==='ram-private-alerts' && expected.includes(r.body)).length;
      },expected);
      await primary.waitForTimeout(3000);
      console.log('Native history count after 3s',await history());
      if (process.env.RAM_DEMO_DIR) for (const card of cards()) {
        const art=await card.locator('#card').getAttribute('data-art');
        await card.screenshot({path:path.join(process.env.RAM_DEMO_DIR,n+'-'+art+'.png')});
      }
      await primary.waitForTimeout(5400);
      console.log('Native history after the cards expired',await history());
    } else {
      expect(await app.evaluate(()=>notices.every(n=>n.silent))).toBe(true);
      expect(await app.evaluate(()=>notices.map(n=>n.body).sort())).toEqual(expected);
      for (const card of cards()) await card.click('#dismiss');
    }
    await primary.click('#openInbox');
    await expect(primary.locator('.inbox-row')).toHaveCount(2);
    if (demo && process.env.RAM_DEMO_DIR) await primary.screenshot({path:path.join(process.env.RAM_DEMO_DIR,n+'-history.png')});
    if (demo) await primary.waitForTimeout(3000);
    await primary.locator('.inbox-row').filter({hasText:'Tab Z'}).click();
    await expect(shells.at(-1).locator('.tab.active .discord-container')).toHaveText('Tab Z');
    await expect(primary.locator('#inboxCount')).toHaveText('1');
    await primary.evaluate(()=>phantom.discord.inbox('clear'));
    console.log('Pair delivered and routed',expected);
  }
  async function stress(n) {
    await app.evaluate(()=>{notices.length=0;});
    await burst(Array.from({length:20},(_,i)=>i));
    await expect.poll(()=>app.evaluate(()=>notices.length)).toBe(20);
    await expect.poll(()=>cards().length).toBe(3);
    await primary.click('#openInbox');
    await expect(primary.locator('.inbox-row.unread')).toHaveCount(20);
    expect(new Set(await primary.locator('.inbox-row b').allTextContents()).size).toBe(20);
    await primary.click('#readInbox');
    await expect(primary.locator('.inbox-row.unread')).toHaveCount(0);
    for (const w of shells) await expect(w.locator('.tab-unread')).toHaveCount(0);
    await primary.click('#clearInbox');
    await expect(primary.locator('.inbox-row')).toHaveCount(0);
    await primary.click('#closeInbox');
    console.log('20 distinct alerts saved, marked read, cleared in',n,'windows');
  }
  try {
    await launch(1);
    await edit(1,'Tab A','orbit','nova');
    await edit(17,'Tab Z','grove','timber');
    await pair(1);
    if (!demo) await stress(1);
    await layout(true);
    await app.close();
    await launch(4);
    if (!demo) {
      await app.evaluate(({session})=>{
        globalThis.posts=[];
        session.fromPartition('ram-telegram').protocol.handle('https',async request=>{
          posts.push((await request.json()).text);
          return Response.json({ok:true});
        });
      });
      expect(await primary.evaluate(async()=>{
        const state=await phantom.telegram.get();
        return (await phantom.telegram.manage('save',{...state,enabled:true,previews:true,
          chat:'12345678',token:'1234567:'+'Z'.repeat(35)})).ok;
      })).toBe(true);
    }
    await pair(4);
    if (!demo) {
      await expect.poll(()=>app.evaluate(()=>posts.length)).toBe(1);
      expect(await app.evaluate(()=>posts[0].split('\n\n').sort())).toEqual([
        'Discord · Window 1 · Tab A\nAvery · Test\nFirst sample message',
        'Discord · Window 4 · Tab Z\nMorgan · Test\nSecond sample message'
      ]);
      await primary.evaluate(async()=>{
        const state=await phantom.telegram.get();
        await phantom.telegram.manage('save',{...state,enabled:false});
      });
      await stress(4);
      expect(await primary.evaluate(()=>phantom.discord.testPair('default2'))).toBe(true);
      await expect(primary.locator('#inboxCount')).toHaveText('2');
      await primary.evaluate(async()=>{
        await phantom.discord.inbox('clear');
        const {uuid}=await phantom.profiles.active();
        const state=await phantom.telegram.get();
        await phantom.telegram.manage('save',{...state,enabled:true});
        await phantom.privateAlerts.set({enabled:true,locked:true});
        if (!(await phantom.pin.set(uuid,'4502')).ok) throw Error('PIN setup failed');
        phantom.security.lock();
      });
      for (const w of shells) {
        await expect(w.locator('#pinOverlay')).toBeVisible();
        await expect(w.locator('#openInbox')).toBeHidden();
        expect(await w.evaluate(()=>phantom.discord.inbox())).toBeNull();
        expect(await w.evaluate(()=>phantom.discord.testPair('default2'))).toBe(false);
      }
      await app.evaluate(()=>{notices.length=0;});
      await burst([1,17]);
      await expect.poll(()=>app.evaluate(()=>posts.slice(1))).toEqual([
        'RAM Browser · Private notification\n\nRAM Browser · Private notification'
      ]);
      await expect.poll(()=>app.evaluate(()=>notices.map(n=>n.body))).toEqual(Array(2).fill('You have a new notification.'));
      for (const w of shells) await expect(w.locator('.tab-unread')).toHaveCount(0);
      for (const w of cards()) await expect(w.locator('#source')).toHaveText('RAM Browser');
      await primary.bringToFront();
      await primary.keyboard.type('4502');
      for (const w of shells) await expect(w.locator('#pinOverlay')).toBeHidden();
      await expect(shells[0].locator('.named-tab .tab-unread')).toHaveText('1');
      await expect(shells[3].locator('.named-tab .tab-unread')).toHaveText('1');
      for (const w of shells.slice(1,3)) await expect(w.locator('.tab-unread')).toHaveCount(0);
      const missed=await primary.evaluate(()=>phantom.discord.inbox());
      expect(missed.map(row=>row.heading)).toEqual(['Private notification','Private notification']);
      // The menu uses the saved bot, requires local confirmation, then locks
      // only after Telegram has accepted both unlocked samples.
      await app.evaluate(({Menu,dialog})=>{
        const item=Menu.getApplicationMenu().getMenuItemById('test-telegram-lock');
        globalThis.runPair=choice=>{
          dialog.showMessageBox=async()=>({response:choice});
          item.click();
        };
        runPair(1);
      });
      await primary.waitForTimeout(350);
      expect(await app.evaluate(()=>posts.length)).toBe(2);
      await app.evaluate(()=>runPair(0));
      await expect.poll(()=>app.evaluate(()=>posts.length)).toBe(3);
      await expect(primary.locator('#pinOverlay')).toBeHidden();
      const unlocked=await app.evaluate(()=>posts[2].split('\n\n'));
      expect(unlocked).toHaveLength(2);
      expect(new Set(unlocked.map(t=>t.split('\n')[0])).size).toBe(2);
      expect(unlocked.every(t=>t.includes('Sample notification from RAM Browser.'))).toBe(true);
      for (const w of shells) await expect(w.locator('#pinOverlay')).toBeVisible({timeout:9000});
      await expect.poll(()=>app.evaluate(()=>posts.slice(3))).toEqual([
        'RAM Browser · Private notification\n\nRAM Browser · Private notification'
      ]);
      await app.close();
      await launch(4,true);
      expect(await primary.evaluate(()=>phantom.discord.inbox())).toEqual([]);
    }
    await layout(false);
    if (!demo) {
      await app.close();
      await launch(1,true);
      await expect(primary.locator('.discord-container').nth(17)).toHaveText('Tab Z');
      expect(await primary.evaluate(()=>phantom.discord.inbox())).toEqual([]);
      await burst([1,17]);
      await expect(primary.locator('#inboxCount')).toHaveText('2');
      await primary.evaluate(()=>phantom.privacy.panic());
      await expect.poll(()=>primary.evaluate(()=>phantom.discord.inbox())).toEqual([]);
    }
  }finally{
    await app?.close();
    fs.rmSync(dir,{recursive:true,force:true});
  }
});

test('restore tab names and inbox after delayed Mac unlock without bypassing the RAM PIN',async()=>{
  test.skip(!process.env.RAM_DISCORD_EXE,'Requires the packaged Discord workspace');
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ram-wake-'));
  let app;
  try {
    app=await electron.launch({
      executablePath:process.env.RAM_DISCORD_EXE,
      args:['--use-mock-keychain','--mute-audio','--host-resolver-rules=MAP * ~NOTFOUND'],
      env:{...process.env,NODE_ENV:'test',RAM_USER_DATA:dir,RAM_REQUIRE_VPN:'0',RAM_PROXY_URL:'',PHANTOM_PROXY_URL:''}
    });
    const page=await app.firstWindow();
    await expect(page.locator('.account-tab')).toHaveCount(20);
    const owner=await page.evaluate(async()=>(await phantom.discord.workspace()).owner);
    await app.evaluate(({session},uuid)=>{
      const store=session.fromPartition('persist:ram-'+uuid+'-default2');
      store.protocol.handle('https',()=>new Response('<title>Offline fixture</title>',{headers:{'content-type':'text/html'}}));
    },owner);
    await page.evaluate(()=>navigateTab([...tabs.values()][1],'https://discord.com/app',false));
    await expect.poll(()=>page.evaluate(()=>[...tabs.values()][1].title)).toBe('Offline fixture');
    await page.evaluate(async()=>{
      const {owner}=await phantom.discord.workspace();
      await phantom.discord.configure({owner,id:'default',name:'Amber'});
      await phantom.discord.configure({owner,id:'default2',name:'Indigo'});
    });
    const second=page.locator('.account-tab').nth(1);
    await expect(second.locator('.discord-container')).toHaveText('Indigo');
    await second.click({button:'right'});
    const opened=app.waitForEvent('window');
    await page.click('#ctxMoveWindow');
    const child=await opened;
    async function check(visible) {
      for (const [shell,name,short] of [[page,'Amber','D1'],[child,'Indigo','D2']]) {
        await expect(shell.locator('.account-tab .discord-container').first()).toHaveText(visible?name:short);
        await expect(shell.locator('#openInbox')).toBeVisible({visible});
      }
    }
    await check(true);
    await app.evaluate(({powerMonitor:m})=>{
      globalThis.idleState='locked';
      m.getSystemIdleState=()=>globalThis.idleState;
      m.emit('lock-screen');
      m.emit('ram-display-sleep',true);
      m.emit('ram-display-sleep',false);
      m.emit('unlock-screen');
    });
    await check(false);
    // The system finally updates its answer without another power event.
    await app.evaluate(()=>{globalThis.idleState='active';});
    await check(true);
    expect(await page.evaluate(async()=> (await phantom.pin.set((await phantom.profiles.active()).uuid,'6217')).ok)).toBe(true);
    await app.evaluate(({powerMonitor:m})=>{
      globalThis.idleState='locked';
      m.emit('ram-display-sleep',true);
      m.emit('lock-screen');
      m.emit('unlock-screen');
    });
    await expect(page.locator('#pinOverlay')).toBeVisible();
    await page.keyboard.type('6217');
    await expect(page.locator('#pinOverlay')).toBeHidden();
    await check(false);
    await app.evaluate(({powerMonitor:m})=>m.emit('ram-display-sleep',false));
    await check(false);
    await app.evaluate(()=>{globalThis.idleState='active';});
    await check(true);
    // A later OS unlock must never unlock RAM itself.
    await app.evaluate(({powerMonitor:m})=>{
      globalThis.idleState='locked';
      m.emit('lock-screen');
      m.emit('unlock-screen');
      globalThis.idleState='active';
    });
    await expect(page.locator('#pinOverlay')).toBeVisible();
    await page.waitForTimeout(500);
    await check(false);
    expect(await page.evaluate(()=>phantom.discord.workspace())).toBeNull();
    await page.keyboard.type('6217');
    await check(true);
    await expect(page.locator('.account-tab')).toHaveCount(19);
    await expect(child.locator('.account-tab')).toHaveCount(1);
  } finally {
    await app?.close();
    fs.rmSync(dir,{recursive:true,force:true});
  }
});
