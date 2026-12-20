'use strict';
const {test,expect}=require('@playwright/test');
const {_electron:electron}=require('playwright');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
let dir,app,page;
async function launch(){
  const exe=process.env.RAM_TEST_EXE;
  app=await electron.launch({
    ...(exe?{executablePath:exe}:{}),
    args:[...(exe?[]:[path.resolve(__dirname,'../..')]),'--use-mock-keychain','--mute-audio'],
    env:{...process.env,NODE_ENV:'test',RAM_USER_DATA:dir,RAM_REQUIRE_VPN:'0',RAM_PROXY_URL:'',PHANTOM_PROXY_URL:''}
  });
  page=await app.firstWindow();
  await expect(page.locator('.tab.active')).toBeVisible();
}
async function settings(){
  await page.click('#btnSettings');
  await page.click('[data-section="orion"]');
  await expect(page.locator('#orionOwner')).toContainText('·');
}
async function preview(){
  await page.click('#orionPaste summary');
  await page.fill('#orionLinks','https://notes.example/1?a=test\nhttps://chat.example/friends#ignore\nhttps://notes.example/2\nfile:///private');
  await page.click('#orionParse');
  await expect(page.locator('#orionCount')).toHaveText('3 tabs · 2 sites');
  await expect(page.locator('#orionSummary')).toContainText('1 skipped');
  await expect(page.locator('#orionLinks')).toHaveValue('');
}
test.beforeEach(async()=>{
  dir=fs.mkdtempSync(path.join(os.tmpdir(),'ram-orion-e2e-'));
  await launch();
});
test.afterEach(async()=>{
  await app?.close();
  fs.rmSync(dir,{recursive:true,force:true});
});
test('preview is disposable and creating a destination leaves the source profile open',async()=>{
  const original=await page.evaluate(()=>phantom.profiles.active());
  await settings();
  await preview();
  await page.click('#orionCancel');
  await expect(page.locator('#orionRows')).toBeEmpty();
  await preview();
  await page.locator('#orionRows input').nth(1).uncheck();
  await page.fill('#orionProfile','Work from Orion');
  await page.click('#orionSave');
  await expect(page.locator('#orionStatus')).toContainText('Saved in Work from Orion');
  expect((await page.evaluate(()=>phantom.profiles.active())).uuid).toBe(original.uuid);
  expect((await page.evaluate(()=>phantom.storage.get())).remember).toBe(false);
  expect(await page.locator('.tab').count()).toBe(1);
  const target=await page.evaluate(async()=>(await phantom.profiles.list()).find(p=>p.name==='Work from Orion'));
  await page.evaluate(uuid=>phantom.profiles.switch(uuid),target.uuid);
  await settings();
  await expect(page.locator('#orionSaved summary')).toContainText('2 tabs · 0/1');
  expect((await page.evaluate(()=>phantom.storage.get())).remember).toBe(true);
  await page.locator('#orionSaved input').first().check();
  await expect(page.locator('#orionSaved summary')).toContainText('1/1');
  await app.close(); app=null;
  await launch();
  await settings();
  await expect(page.locator('#orionSaved summary')).toContainText('1/1');
  await page.evaluate(()=>phantom.privacy.panic());
  await settings();
  await expect(page.locator('#orionSaved')).toContainText('No windows');
});

test('active profile imports are isolated, ordered, resumable and defer background navigation',async()=>{
  await app.evaluate(({dialog})=>{dialog.showMessageBox=async()=>({response:1});});
  await page.evaluate(()=>phantom.storage.remember(true));
  await settings();
  await page.selectOption('#orionContainer','work');
  await preview();
  await page.click('#orionSave');
  await expect(page.locator('#orionSaved summary')).toContainText('3 tabs');
  await preview();
  await expect(page.locator('#orionRows')).toContainText('Already listed');
  await page.click('#orionCancel');
  if (process.env.RAM_ORION_PREVIEW) {
    await preview();
    await page.screenshot({path:process.env.RAM_ORION_PREVIEW});
    await page.click('#orionCancel');
  }
  await page.selectOption('#orionContainer','social');
  await expect(page.locator('#orionSaved')).toContainText('No windows');
  await page.selectOption('#orionContainer','work');
  const uuid=await page.evaluate(async()=>(await phantom.profiles.active()).uuid);
  await app.evaluate(({session},id)=>{
    globalThis.loads=[];
    session.fromPartition('persist:ram-'+id+'-work').protocol.handle('https',r=>{
      if(!r.url.endsWith('favicon.ico')) globalThis.loads.push(r.url);
      return new Response('<title>Sample</title>',{headers:{'content-type':'text/html'}});
    });
  },uuid);
  await page.getByRole('button',{name:'Open tabs',exact:true}).click();
  await expect(page.locator('.tab')).toHaveCount(4);
  await expect.poll(()=>app.evaluate(()=>globalThis.loads)).toEqual(['https://notes.example/1']);
  await page.locator('.tab').nth(2).click();
  await expect.poll(()=>app.evaluate(()=>globalThis.loads)).toEqual(['https://notes.example/1','https://chat.example/friends']);
  await page.evaluate(()=>phantom.wipe.container('work'));
  await settings();
  await expect(page.locator('#orionSaved')).toContainText('No windows');
});

test('locking discards the preview and blocks access to saved lists',async()=>{
  await page.evaluate(async()=>{const {uuid}=await phantom.profiles.active();await phantom.pin.set(uuid,'4912');});
  await settings();await preview();
  await page.evaluate(()=>phantom.security.lock());
  await expect(page.locator('#pinOverlay')).toBeVisible();
  await expect(page.locator('#orionRows')).toBeEmpty();
  expect((await page.evaluate(()=>phantom.orion.preview('https://example.org/'))).error).toBeTruthy();
});

test('a site opened from an import uses the existing RAM container session and removal leaves tabs open',async()=>{
  await app.evaluate(({dialog})=>{dialog.showMessageBox=async()=>({response:1});});
  await page.evaluate(()=>phantom.storage.remember(true));
  const uuid=await page.evaluate(async()=>(await phantom.profiles.active()).uuid);
  await app.evaluate(({session},id)=>{
    session.fromPartition('persist:ram-'+id+'-default').protocol.handle('https',r=>
      new Response(r.url.endsWith('/start') ?
        '<script>localStorage.setItem("demo-account","demo");document.title="Demo ready"</script>' :
        '<script>document.title=localStorage.getItem("demo-account")==="demo"?"Existing demo":"New visitor"</script>',
        {headers:{'content-type':'text/html'}}));
  },uuid);
  await page.fill('#urlInput','https://notes.example/start');
  await page.press('#urlInput','Enter');
  await expect(page.locator('.tab.active')).toContainText('Demo ready');
  await settings();await preview();
  await page.click('#orionSave');
  await page.locator('#orionSaved').getByRole('button',{name:'Visit'}).first().click();
  await expect(page.locator('.tab.active')).toContainText('Existing demo');
  await expect(page.locator('.tab')).toHaveCount(3);
  await settings();
  await page.getByRole('button',{name:'Remove list'}).click();
  await page.getByRole('button',{name:'Confirm removal'}).click();
  await expect(page.locator('#orionSaved')).toContainText('No windows');
  await expect(page.locator('.tab')).toHaveCount(3);
});
