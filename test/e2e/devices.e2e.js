'use strict';
const { test, expect } = require('@playwright/test');
const { _electron: electron } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

let app, page, dir;
const hardware = process.env.RAM_LOCAL_MEDIA_TEST === '1';

test.beforeEach(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(),'ram-devices-'));
  const exe = process.env.RAM_TEST_EXE;
  app = await electron.launch({
    ...(exe ? {executablePath:exe} : {}),
    args:[...(exe ? [] : [path.resolve(__dirname,'../..')]), '--use-mock-keychain',
      ...(hardware ? [] : ['--use-fake-device-for-media-stream'])],
    env:{...process.env,NODE_ENV:'test',RAM_USER_DATA:dir,RAM_REQUIRE_VPN:'0',RAM_PROXY_URL:'',PHANTOM_PROXY_URL:''}
  });
  page = await app.firstWindow();
  await page.waitForSelector('.tab.active');
  await app.evaluate(({session,dialog})=>{
    // Return a synthetic secure page entirely inside the disposable session.
    session.fromPartition('ram-default').protocol.handle('https', () => new Response(
      '<!doctype html><title>Local device test</title><body style="background:#d94828"></body>',
      {headers:{'content-type':'text/html','content-security-policy':"default-src 'none'; style-src 'unsafe-inline'"}}));
    dialog.showMessageBox = async(_win,opts)=>({response:opts.message.includes('https://device.invalid') ? 1 : 0});
  });
  await page.fill('#urlInput','https://device.invalid/');
  await page.press('#urlInput','Enter');
  await expect(page.locator('.tab.active')).toContainText('Local device test');
});

test.afterEach(async () => {
  await app?.close();
  fs.rmSync(dir,{recursive:true,force:true});
});

test('web contents restrict WebRTC and the vault terminates a granted document', async()=>{
  const view = await app.evaluate(({BrowserWindow})=>{
    const wc = BrowserWindow.getAllWindows()[0].contentView.children.find(v=>v.webContents).webContents;
    return { id:wc.id, policy:wc.getWebRTCIPHandlingPolicy(),url:wc.getURL() };
  });
  expect(view.policy).toBe('disable_non_proxied_udp');
  expect(view.url).toBe('https://device.invalid/');
  const capture = () => app.evaluate(({webContents},id)=>webContents.fromId(id).executeJavaScript(`
    (async()=>{
      try {
        const stream = await navigator.mediaDevices.getUserMedia({audio:true, video:true});
        const tracks = stream.getTracks();
        setTimeout(()=>tracks.forEach(t=>t.stop()),2500);
        return tracks.map(t=>t.kind+':'+t.readyState).sort();
      } catch (error) { return error.name; }
    })()`),view.id);
  expect(await capture()).toBe('NotAllowedError');
  await page.evaluate(()=>phantom.vault.setMode('session'));
  const granted = await capture();
  await page.evaluate(()=>phantom.vault.setMode('locked'));
  expect(granted).toEqual(['audio:live','video:live']);
  await expect.poll(()=>app.evaluate(({webContents},id)=>!webContents.fromId(id),view.id)).toBe(true);
  await expect(page.locator('.tab.active')).toContainText('Media stopped');
});

test('screenshot keeps the page, masks browser controls and applies solid redactions',async()=>{
  await page.click('#btnPrivacy');
  await page.click('#screenshotPanelBtn');
  await expect(page.locator('#screenshotOverlay')).toBeVisible();
  await page.keyboard.press('Enter');
  const img = page.locator('#screenshotImg');
  await expect(img).toBeVisible();
  const pixels = () => img.evaluate(async el=>{
    await el.decode();
    const c = document.createElement('canvas');
    c.width = el.naturalWidth; c.height = el.naturalHeight;
    const ctx=c.getContext('2d');
    ctx.drawImage(el,0,0);
    return [0,c.height/2,c.height-1].map(y=>Array.from(ctx.getImageData(c.width/2,y,1,1).data));
  });
  const mask=[24,37,32,255];
  expect(await pixels()).toEqual([mask,[217,72,40,255],mask]);
  const box = await img.boundingBox();
  const x = box.x+box.width/2, y=box.y+box.height/2;
  await page.mouse.move(x-25,y-25);
  await page.mouse.down();
  await page.mouse.move(x+25,y+25);
  await page.mouse.up();
  await page.click('#screenshotApplyBlurBtn');
  expect(await pixels()).toEqual([mask,mask,mask]);
  await page.keyboard.press('Escape');
  await expect(page.locator('#screenshotPreview')).toBeHidden();
  expect(await img.getAttribute('src')).toBe(null);
});

test('WebRTC gathers no local host candidates in a RAM tab',async()=>{
  const candidates = await app.evaluate(({BrowserWindow})=>{
    const wc = BrowserWindow.getAllWindows()[0].contentView.children.find(v=>v.webContents).webContents;
    return wc.executeJavaScript(`(async()=>{
      const peer = new RTCPeerConnection({iceServers:[]});
      const types = [];
      try {
        const ended = new Promise((resolve,reject)=>{
          const timeout = setTimeout(()=>reject(Error('ICE gathering timeout')),5000);
          peer.onicecandidate = e=>{
            if (e.candidate) types.push(e.candidate.type);
            else {clearTimeout(timeout);resolve();}
          };
        });
        peer.createDataChannel('local');
        await peer.setLocalDescription(await peer.createOffer());
        await ended;
        return types;
      } finally {peer.close();}
    })()`);
  });
  expect(candidates).not.toContain('host');
});

test('About uses the RAM artwork and disables unsigned updates',async()=>{
  await page.click('#btnSettings');
  await page.click('[data-section=about]');
  await expect(page.locator('#autoUpdates')).toBeDisabled();
  await expect(page.locator('#updateStatus')).toContainText('Developer ID');
  expect(await page.locator('.s-about-logo img').evaluate(async img=>{await img.decode();return img.naturalWidth;})).toBe(1024);
});
