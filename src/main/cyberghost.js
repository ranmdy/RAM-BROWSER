'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { replaceFile } = require('./profiles/secure-store');

const id = 'ffbkglfijbcbgblgflchnbphjdllaogb';
const root = path.join(os.homedir(), 'Library', 'Application Support', 'RAM Browser Engines', '159.0.8154.112-10.0.0');
const executable = path.join(root,'chrome-mac-arm64','Google Chrome for Testing.app','Contents','MacOS','Google Chrome for Testing');
const extension = path.join(root,'cyberghost');
const countries = ['Romania', 'Netherlands', 'Germany', 'United States'];
const probe = 'https://www.cloudflare.com/cdn-cgi/trace';
const available = () => process.platform === 'darwin' && process.arch === 'arm64' &&
  [executable, path.join(extension,'manifest.json')].every(p => fs.existsSync(p));

function prepareProfile(dir) {
  fs.mkdirSync(path.join(dir, 'Default'), { recursive: true, mode: 0o700 });
  fs.writeFileSync(path.join(dir, 'Default', 'Preferences'), JSON.stringify({
    extensions: { pinned_extensions: [id] },
    credentials_enable_service: false,
    profile: { password_manager_enabled: false, default_content_setting_values: {
      notifications: 2, media_stream_camera: 2, media_stream_mic: 2, geolocation: 2
    } },
    browser: { check_default_browser: false },
    webrtc: { ip_handling_policy: 'disable_non_proxied_udp' }
  }), { mode: 0o600 });
}
function flags() {
  return [
    '--no-first-run', '--no-default-browser-check', '--disable-background-networking',
    '--disable-background-mode', '--disable-sync', '--disable-component-update',
    '--force-webrtc-ip-handling-policy=disable_non_proxied_udp',
    '--lang=en-US', '--load-extension=' + extension
  ];
}

// Ask Chromium to interpret the extension's public proxy setting. Never run
// PAC code in Node or expose the script, server or helper pipe to a renderer.
async function resolveEndpoint(resolver, setting) {
  const data = setting?.value?.pacScript?.data;
  if (setting?.levelOfControl !== 'controlled_by_this_extension' ||
      setting.value?.mode !== 'pac_script' || typeof data !== 'string' ||
      !data.length || data.length > 65536) throw Error('Missing extension route');
  const pacScript = 'data:application/x-ns-proxy-autoconfig;base64,' + Buffer.from(data).toString('base64');
  await resolver.setProxy({mode:'pac_script', pacScript});
  const route = await resolver.resolveProxy(probe);
  // Fail closed on direct fallbacks, chains, unencrypted transports, or a
  // provider change outside the pinned 10.0.0 extension's HTTPS server pool.
  const match = /^HTTPS ([a-z0-9-]+\.[a-z0-9-]+\.nodes\.gen4\.ninja:9002)$/.exec(route);
  if (!match) throw Error('Unsupported extension route');
  return 'https://' + match[1];
}

async function currentSetting(page) {
  if (page.url() !== 'chrome-extension://' + id + '/src/popup.html') throw Error('Unexpected extension page');
  return page.evaluate(() => chrome.proxy.settings.get({}));
}

// One disposable, sandboxed background instance. Playwright communicates by
// private child-process pipes. Browsing tabs, history and cookies stay in RAM.
async function launchHelper(dir, country, offline) {
  const { chromium } = require('playwright-core');
  prepareProfile(dir);
  const context = await chromium.launchPersistentContext(dir, {
    executablePath:executable, headless:true, chromiumSandbox:true,
    ignoreDefaultArgs:['--disable-extensions'], timeout:12000,
    args:offline ? [...flags(),'--host-resolver-rules=MAP * ~NOTFOUND'] : flags()
  });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    await page.goto('chrome-extension://' + id + '/src/popup.html');
    const valid = await page.evaluate(expected => chrome.runtime.id === expected &&
      chrome.runtime.getManifest().version === '10.0.0', id);
    if (!valid) throw Error('Unexpected extension version');
    const selected = page.getByTestId('selected-location');
    await selected.click();
    await page.locator('[data-testid^="location-item-"]').filter({hasText:country}).click();
    if ((await selected.innerText()).trim() !== country) throw Error('Location unavailable');
    const power = page.getByRole('button').first();
    await power.click();
    const connected = page.getByText('Connected',{exact:true});
    await connected.waitFor();
    const setting = await currentSetting(page);
    return {
      setting,
      onLoss(cb) { context.once('close',cb); page.once('close',cb); page.once('crash',cb); },
      async healthy() {
        const next = await currentSetting(page);
        return next.levelOfControl === 'controlled_by_this_extension' &&
          next.value?.pacScript?.data === setting.value?.pacScript?.data && await connected.isVisible();
      },
      async close() {
        try {
          if (!page.isClosed() && await connected.isVisible()) {
            await power.click({timeout:1200});
            await page.getByText('Start a Connection',{exact:true}).waitFor({timeout:1200});
          }
        } catch { /* Always terminate the isolated process, even after a crash. */ }
        await context.close();
      }
    };
  } catch (err) {
    await context.close();
    throw err;
  }
}

function processAlive(pid) {
  if (!Number.isSafeInteger(pid) || pid <= 0) return true;
  try { process.kill(pid, 0); return true; }
  catch (error) { return error.code !== 'ESRCH'; }
}

// Only reclaim directories explicitly marked by RAM. Chromium can outlive
// its parent briefly, so check its own SingletonLock as well as the owner.
async function recoverSessions(parent, alive = processAlive) {
  let failed = false;
  let entries;
  try {
    const stat = await fs.promises.lstat(parent);
    if (!stat.isDirectory()) return false;
    entries = await fs.promises.readdir(parent, { withFileTypes:true });
  } catch (error) { return error.code === 'ENOENT'; }
  for (const entry of entries) {
    if (!entry.isDirectory() || !/^session-[a-zA-Z0-9]{6}$/.test(entry.name)) continue;
    const dir = path.join(parent,entry.name);
    try {
      const marker = path.join(dir,'.ram-owner');
      if (!(await fs.promises.lstat(marker)).isFile()) continue;
      const owner = JSON.parse(await fs.promises.readFile(marker,'utf8'));
      if (owner.version !== 1 || alive(owner.pid)) continue;
      try {
        const target = await fs.promises.readlink(path.join(dir,'SingletonLock'));
        const lock = /^(.*)-(\d+)$/.exec(target);
        if (!lock || lock[1] !== os.hostname() || alive(Number(lock[2]))) { failed = true; continue; }
      } catch (error) { if (error.code !== 'ENOENT') throw error; }
      await fs.promises.rm(dir,{ recursive:true, maxRetries:3 });
    } catch { failed = true; }
  }
  return !failed;
}

function createCyberGhost({userData, notify, resolver, applyRoute, closeConnections,
  offline = false, launch = launchHelper, installed = available}) {
  const parent = path.join(userData,'vpn-sessions');
  const preference = path.join(userData, 'cyberghost-startup.json');
  let reconnect = '', pending = false;
  let phase = 'idle', country = '', endpoint = '', cleanupFailed = false;
  let helper, dir, timer, work = Promise.resolve(), generation = 0;
  function status() {
    return {available:installed(),phase,country,cleanupFailed,countries,reconnect};
  }
  function setPhase(value) {
    phase = value;
    notify(status());
  }
  function queue(action) {
    work = work.then(action,action);
    return work;
  }
  async function initialize() {
    cleanupFailed = !await recoverSessions(parent);
    try {
      const saved = JSON.parse(await fs.promises.readFile(preference, 'utf8'));
      if (!countries.includes(saved.country)) throw Error('Invalid startup country');
      country = reconnect = saved.country;
      pending = true;
      phase = 'blocked';
    } catch (error) {
      if (error.code !== 'ENOENT') phase = 'blocked';
    }
  }
  function resume() {
    if (!pending) return Promise.resolve(status());
    pending = false;
    return connect(reconnect);
  }
  async function saveReconnect(enabled) {
    if (enabled) {
      if (phase !== 'connected' || !countries.includes(country)) throw Error('Connect to CyberGhost first.');
      const selected = country;
      await replaceFile(preference, JSON.stringify({country:selected}));
      reconnect = selected;
    } else {
      await fs.promises.rm(preference,{force:true});
      reconnect = '';
      pending = false;
    }
    notify(status());
    return status();
  }
  async function cleanup() {
    clearInterval(timer);
    const closing = helper;
    helper = null;
    try {
      await closing?.close();
      if (dir) await fs.promises.rm(dir,{recursive:true,force:true,maxRetries:4});
    } catch { cleanupFailed = true; }
    dir = null;
  }
  function stop(explicit = false) {
    pending = false;
    if (phase === 'idle') return Promise.resolve(status());
    const ticket = ++generation;
    setPhase('disconnecting');
    clearInterval(timer);
    return queue(async()=>{
      await cleanup();
      if (ticket !== generation) return status();
      try {
        await closeConnections();
        endpoint = '';
        if (explicit) {
          await saveReconnect(false);
          await applyRoute('');
        }
        if (ticket !== generation) return status();
        country = '';
        setPhase(explicit ? 'idle' : 'blocked');
      } catch { setPhase('blocked'); }
      return status();
    });
  }
  function connect(location) {
    if (!installed() || !countries.includes(location) || !['idle','blocked'].includes(phase)) {
      return Promise.resolve({...status(),error:'CyberGhost is unavailable.'});
    }
    country = location;
    const ticket = ++generation;
    const lost = () => { if (ticket === generation) void stop(false); };
    setPhase('connecting');
    return queue(async()=>{
      try {
        await closeConnections();
        if (ticket !== generation) return status();
        fs.mkdirSync(parent,{recursive:true,mode:0o700});
        dir = fs.mkdtempSync(path.join(parent,'session-'));
        fs.writeFileSync(path.join(dir,'.ram-owner'), JSON.stringify({version:1,pid:process.pid}), { mode:0o600 });
        helper = await launch(dir,location,offline);
        if (ticket !== generation) return status();
        helper.onLoss(lost);
        const url = await resolveEndpoint(resolver(),helper.setting);
        if (ticket !== generation) return status();
        // A container created during the transition must inherit this same
        // endpoint. The network gate stays closed until all routes match.
        endpoint = url;
        await applyRoute(url);
        if (ticket !== generation) return status();
        let checking = false;
        timer = setInterval(async()=>{
          if (checking || ticket !== generation) return;
          checking = true;
          try { if (!await helper.healthy()) lost(); } catch { lost(); }
          finally { checking = false; }
        },5000);
        timer.unref();
        setPhase('connected');
      } catch {
        if (ticket === generation) {
          ++generation;
          await cleanup();
          endpoint = '';
          setPhase('blocked');
        }
      }
      return status();
    });
  }
  return { connect, stop, status, initialize, resume,
    setReconnect: enabled => queue(() => saveReconnect(enabled)), get phase(){return phase;}, get country(){return country;}, get endpoint(){return endpoint;} };
}

module.exports = { id, root, executable, extension, flags, prepareProfile, createCyberGhost,
  resolveEndpoint, launchHelper, probe, recoverSessions };
