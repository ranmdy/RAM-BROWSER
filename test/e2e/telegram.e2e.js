'use strict';
const {test,expect}=require('@playwright/test');
const {_electron:electron}=require('playwright');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');

test('Telegram setup, redaction, destination changes, persistence and removal',async()=>{
  test.setTimeout(60000);
  const exe=process.env.RAM_DISCORD_EXE;
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ram-bot-'));
  const token='1234567:'+'A'.repeat(35);
  const first='12345678';
  let app,page;
  const messages=()=>app.evaluate(()=>globalThis.deliveries);
  async function launch(setup) {
    app=await electron.launch({
      ...(exe ? {executablePath:exe}:{}),
      args:[...exe?[]:[path.resolve(__dirname,'../..')],...setup?['--setup-telegram']:[],
        '--use-mock-keychain','--mute-audio','--host-resolver-rules=MAP * ~NOTFOUND'],
      env:{...process.env,NODE_ENV:'test',RAM_USER_DATA:dir,RAM_REQUIRE_VPN:'0',RAM_PROXY_URL:'',
        PHANTOM_PROXY_URL:'',RAM_TELEGRAM_CHAT_ID:first}
    });
    page=await app.firstWindow();
    await page.waitForSelector('.tab.active');
    await app.evaluate(({session,Notification})=>{
      globalThis.notices=[];
      Notification.prototype.show=function(){notices.push([this.title,this.body]);};
      Notification.removeGroup=()=>{};
      globalThis.deliveries=[];
      session.fromPartition('ram-telegram').protocol.handle('https',async req=>{
        const url=new URL(req.url);
        if(url.hostname!=='api.telegram.org'||!url.pathname.endsWith('/sendMessage')) return new Response('',{status:400});
        deliveries.push(await req.json());
        return new Response('{"ok":true}',{headers:{'content-type':'application/json'}});
      });
    });
  }
  async function open() {
    await page.click('#btnSettings');
    await page.click('[data-section=telegram]');
    await expect(page.locator('#tgChat')).toBeEnabled();
  }
  try {
    await launch(true);
    await expect(page.locator('#tgChat')).toHaveValue(first);
    await expect(page.locator('#tgEnabled')).not.toBeChecked();
    await expect(page.locator('#tgLocked')).toHaveValue('private');
    expect(await messages()).toHaveLength(0);
    if (process.env.RAM_TELEGRAM_SCREENSHOT) await page.screenshot({path:process.env.RAM_TELEGRAM_SCREENSHOT});
    await page.fill('#tgToken',token);
    await page.click('#tgTest');
    await expect(page.locator('#tgFeedback')).toContainText('accepted');
    expect((await messages())[0]).toMatchObject({chat_id:first,text:expect.stringContaining('Telegram test')});
    expect((await page.evaluate(()=>phantom.telegram.get())).configured).toBe(false);
    await page.click('#tgEnabled + span');
    await page.click('#tgSave');
    await expect(page.locator('#tgToken')).toHaveValue('');
    await expect(page.locator('#tgState')).toContainText('On');
    const state=await page.evaluate(()=>phantom.telegram.get());
    expect(state.enabled).toBe(true);
    await page.evaluate(()=>phantom.settings.setRequireVpn(true));
    await page.click('#tgTest');
    await expect(page.locator('#tgFeedback')).toContainText('blocked');
    expect(await messages()).toHaveLength(1);
    await page.evaluate(()=>phantom.settings.setRequireVpn(false));
    expect(JSON.stringify(state)).not.toContain(token);
    expect(await page.evaluate(id=>phantom.profiles.getPrefs(id),state.owner)).not.toHaveProperty('telegram');
    expect(await page.evaluate(()=>JSON.stringify(localStorage))).not.toContain(token);
    expect(fs.readFileSync(path.join(dir,'profiles',state.owner,'prefs.enc')).includes(token)).toBe(false);
    await page.evaluate(()=>phantom.notify('RAM Browser','Private app text'));
    await expect.poll(messages).toHaveLength(2);
    expect((await messages())[1].text).toBe('RAM Browser notification');
    await page.fill('#tgChat','-10012345678');
    await page.fill('#tgTopic','73');
    await page.click('#tgDetails + span');
    await page.click('#tgSave');
    await expect(page.locator('#tgState')).toContainText('Topic 73');
    expect(await page.evaluate(old=>phantom.telegram.manage('remove',old),state)).toMatchObject({ok:false});
    await app.close();
    await launch(false);
    await open();
    await expect(page.locator('#tgChat')).toHaveValue('-10012345678');
    await expect(page.locator('#tgDetails')).toBeChecked();
    await expect(page.locator('#tgToken')).toHaveValue('');
    await page.click('#settingsBack');
    const uuid=await page.evaluate(async()=>{
      await phantom.privateAlerts.set({enabled:true,locked:true,illustrated:false});
      return (await phantom.profiles.active()).uuid;
    });
    await app.evaluate(({session,webContents},name)=>{
      const jar=session.fromPartition(name);
      jar.protocol.handle('https',()=>new Response('<title>Fixture</title>',{headers:{'content-type':'text/html'}}));
      globalThis.guest=()=>webContents.getAllWebContents().find(w=>w.session===jar);
    },exe ? 'persist:ram-'+uuid+'-default' : 'ram-default');
    await page.evaluate(()=>navigateActive('https://discord.com/app'));
    await expect.poll(()=>app.evaluate(()=>guest()?.getTitle())).toBe('Fixture');
    const send=()=>app.evaluate(()=>guest().executeJavaScript('void new Notification("Example sender",{body:"Example text"})'));
    await send();
    await expect.poll(messages).toHaveLength(1);
    expect((await messages())[0]).toMatchObject({chat_id:'-10012345678',message_thread_id:73,
      text:expect.stringContaining('Example sender\nExample text')});
    if (exe) expect((await messages())[0].text).toContain('Window 1 · D1');
    await open();
    await page.fill('#tgToken','unsaved');
    await page.evaluate(async uuid=>{
      await phantom.pin.set(uuid,'4862');
      phantom.security.lock();
    },uuid);
    await expect(page.locator('#pinOverlay')).toBeVisible();
    await expect(page.locator('#tgToken')).toHaveValue('');
    expect(await page.evaluate(()=>phantom.telegram.get())).toBeNull();
    await send();
    await expect.poll(messages,{timeout:6000}).toHaveLength(2);
    expect((await messages())[1].text).toBe('RAM Browser · Private notification');
    await page.keyboard.type('4862');
    await expect(page.locator('#pinOverlay')).toBeHidden();
    if (process.platform==='darwin') {
      await page.click('[data-section=notifications]');
      await expect(page.locator('#powerMode')).toHaveValue('off');
      await page.selectOption('#powerMode','always');
      const power=()=>page.evaluate(async()=>(await phantom.privateAlerts.get()).power);
      await expect.poll(async()=>(await power())?.reason,{timeout:12000}).toMatch(/^(active|low)$/);
      const awake=(await power()).active;
      if (awake) {
        const assertions=()=>require('node:child_process').execFileSync('/usr/bin/pmset',['-g','assertions'],{encoding:'utf8'})
          .split('\n').filter(line=>line.includes('pid '+app.process().pid+'(')).join('\n');
        await expect.poll(assertions).toMatch(/NoIdleSleepAssertion|PreventUserIdleSystemSleep/);
        expect(assertions()).not.toMatch(/NoDisplaySleepAssertion|PreventUserIdleDisplaySleep/);
      }
      await page.click('#previewAlerts + span');
      await expect(page.locator('#previewAlerts')).toBeEnabled();
      await page.click('[data-section=telegram]');
      await page.selectOption('#tgLocked','full');
      await expect(page.locator('#tgLockedWarning')).toContainText('Everyone');
      await page.click('#tgSave');
      await expect(page.locator('#tgFeedback')).toContainText('saved');
      await page.click('#settingsBack');
      await app.evaluate(({powerMonitor})=>powerMonitor.emit('ram-display-sleep',true));
      await send();
      await expect.poll(messages,{timeout:6000}).toHaveLength(3);
      expect((await messages())[2].text).toContain('Example sender\nExample text');
      await app.evaluate(({powerMonitor})=>powerMonitor.emit('lock-screen'));
      await expect(page.locator('#pinOverlay')).toBeVisible();
      await app.evaluate(()=>guest().executeJavaScript('void new Notification("Alex (#chat, Lounge)",{body:"Locked sample"})'));
      await expect.poll(messages,{timeout:6000}).toHaveLength(4);
      const full=(await messages())[3].text;
      expect(full).toContain('Alex (#chat, Lounge)\nLocked sample');
      if (exe) expect(full).toContain('Window 1 · D1');
      const generic=['RAM Browser','You have a new notification.'];
      expect(await app.evaluate(()=>notices.slice(-2))).toEqual([generic,generic]);
      expect(await page.evaluate(()=>phantom.telegram.get())).toBeNull();
      await expect(page.locator('#lockedAlert')).not.toContainText('Locked sample');
      await app.evaluate(({powerMonitor})=>{
        powerMonitor.emit('ram-display-sleep',false);
        powerMonitor.emit('unlock-screen');
      });
      await page.keyboard.type('4862');
      await expect(page.locator('#pinOverlay')).toBeHidden();
      if (exe) expect(JSON.stringify(await page.evaluate(()=>phantom.discord.inbox()))).not.toContain('Locked sample');
      await open();
      await expect(page.locator('#tgLocked')).toHaveValue('full');
      await page.fill('#tgChat','7777');
      await expect(page.locator('#tgLocked')).toHaveValue('private');
      await page.click('#settingsBack');
    }
    const stale=await page.evaluate(()=>phantom.telegram.get());
    const switched=await page.evaluate(async()=>{
      const other=await phantom.profiles.create({name:'Other'});
      return phantom.profiles.switch(other.uuid,null);
    });
    expect(switched.result).toBe('ok');
    expect((await page.evaluate(()=>phantom.telegram.get())).configured).toBe(false);
    expect((await page.evaluate(()=>phantom.privateAlerts.get())).powerMode).toBe('off');
    expect((await page.evaluate(value=>phantom.telegram.manage('test',value),stale)).ok).toBe(false);
    expect((await page.evaluate(uuid=>phantom.profiles.switch(uuid,'4862'),uuid)).result).toBe('ok');
    await open();
    await expect(page.locator('#tgChat')).toHaveValue('-10012345678');
    await page.click('#tgRemove');
    await expect(page.locator('#tgChat')).toHaveValue('');
    expect((await page.evaluate(()=>phantom.telegram.get())).configured).toBe(false);
    await page.evaluate(()=>phantom.notify('RAM Browser','Disconnected'));
    await page.waitForTimeout(400);
    expect(await messages()).toHaveLength(process.platform==='darwin'?4:2);
  }finally{
    await app?.close();
    fs.rmSync(dir,{recursive:true,force:true});
  }
});
