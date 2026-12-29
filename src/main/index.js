'use strict';

const { app, BrowserWindow, WebContentsView, ipcMain, net, session, globalShortcut, clipboard, Notification, Menu, dialog } = require('electron');
const path = require('node:path');

// ── profiles ──────────────────────────────────────────────────────────────────
const profileManager = require('./profiles/manager');
const { verifyPin, setPin, setDecoyPin } = require('./profiles/pin');
const { createSnapshotManager, clearSnapshotFiles } = require('./privacy/tab-snapshot');

// ── privacy ───────────────────────────────────────────────────────────────────
const { wipeEngine, formatCountdown } = require('./privacy/wipe-engine');

// ── security ──────────────────────────────────────────────────────────────────
const screenshotSecurity = require('./security/screenshot');
const { stripDataUrlMetadata } = require('./security/exif-strip');
const { createCyberGhost, probe } = require('./cyberghost');
const orion = require('./privacy/orion');
const { importCookies } = require('./privacy/cookie-import');
const { routeStatus, evaluateRequest } = require('./privacy/request-policy');
const { pathToFileURL } = require('node:url');
const shellURL = pathToFileURL(path.join(__dirname, '../../phantom-browser-ui.html')).href;


// ── containers ────────────────────────────────────────────────────────────────
const { CONTAINERS, HOUR, validInterval, partitionsFor: makePartitions, policyFor } = require('./privacy/session-policy');
const discord = require('./privacy/discord-workspace');
const {createMonitor,watchPower}=require('./privacy/notification-power');
const tabTransfer = require('./tab-transfer');
// The shipping app includes the multi-account workspace. Plain test fixtures
// can still exercise the five-container defaults without opening 20 pages.
const discordWorkspace = require('../../package.json').ramWorkspace === 'discord' ||
  (!app.isPackaged && process.env.NODE_ENV !== 'test' && process.platform === 'darwin');
const sessionNames = discordWorkspace ? [...discord.slots.map(slot=>slot.id),'finance'] : CONTAINERS;
const partitionsFor = (uuid,remember) => makePartitions(uuid,remember,sessionNames);
const PARTITIONS = partitionsFor(null, false);
let rememberSignIns = false;
let savedWipeOnQuit = false;
// Inactive profiles retain their own quit policy even after a profile switch.
const pendingQuitWipes = new Set();
let quitting = false;

// ── env config ────────────────────────────────────────────────────────────────
// Test hook: point userData at a scratch dir so e2e runs never touch the
// real profiles/prefs on this machine.
if (discordWorkspace) {
  // Electron 45 derives the macOS Keychain service from the pre-ready name.
  // Preserve the previous identity and data path without migrating secrets.
  app.setName(process.platform === 'darwin' ? 'RAM Discord' : 'RAM Browser');
  const root = process.env.RAM_USER_DATA || path.join(app.getPath('appData'),'RAM Discord');
  require('node:fs').mkdirSync(root,{recursive:true,mode:0o700});
  app.setPath('userData',root);
  app.setPath('sessionData',root);
} else if (process.env.RAM_USER_DATA) app.setPath('userData', process.env.RAM_USER_DATA);

// One writer per userData directory, including counters and profile migrations.
if (!app.requestSingleInstanceLock()) app.exit(0);
app.on('second-instance', () => {
  if (mainWindow && !mainWindow.isDestroyed()) { mainWindow.show(); mainWindow.focus(); }
});

const { createUpdates, localUpdateStatus } = require('./updates');
const updates = createUpdates({
  app, updater:require('electron').autoUpdater,
  notify:status => broadcast('updates:state',status)
});

const { createPinGuard } = require('./profiles/pin-guard');
const pinGuard = createPinGuard({
  root: path.join(app.getPath('userData'), 'profiles'),
  async wipe(uuid) {
    if (uuid === activeProfileUuid) return performPanic();
    // Failed attempts to enter a different profile must never wipe the
    // unrelated session currently in the foreground.
    const profile = await profileManager.getProfile(uuid);
    if (!profile) throw Error('Unknown profile');
    await Promise.all([clearSavedWindows(uuid),clearSnapshotFiles(profileManager.profileDir(uuid)),
      ...(profile.rememberSignIns ? [...partitionsFor(uuid,true).values()].map(clearPartition) : [])]);
  }
});

let proxyUrl = process.env.RAM_PROXY_URL || process.env.PHANTOM_PROXY_URL || '';
const enforceProxy = process.env.RAM_REQUIRE_VPN === '1';
let requireProxy = enforceProxy;
let routingError = false;
let changingRoute = false;
let sessionEpoch = 0;
let lockEpoch = 0;
let resetting = false;
// Every container must have acknowledged the active route before it can
// send traffic. This includes windows opened while a connection is changing.
const appliedRoutes = new WeakMap();
async function applySessionRoute(store, url) {
  appliedRoutes.delete(store);
  await store.setProxy(proxyConfig(url));
  await store.closeAllConnections();
  await store.clearHostResolverCache();
  const expected = url ? 'HTTPS ' + new URL(url).host : 'DIRECT';
  if (await store.resolveProxy(probe) !== expected) {
    throw Error('Route mismatch');
  }
  appliedRoutes.set(store,url);
}
const ghost = createCyberGhost({
  userData:app.getPath('userData'),
  offline:process.env.NODE_ENV === 'test' && process.env.RAM_GHOST_LIVE !== '1',
  notify(state) {
    broadcast('cyberghost:state',state);
    broadcast('network:status',networkStatus());
  },
  resolver:() => session.fromPartition('ram-cyberghost-resolver'),
  closeConnections:() => Promise.all(managedSessions().map(s=>s.closeAllConnections())),
  async applyRoute(url) {
    // When an environment proxy conflicts with saved CyberGhost startup,
    // resetting CyberGhost must retain the explicitly supplied route.
    if (!url && proxyUrl) {
      await Promise.all(managedSessions().map(async store => {
        await store.setProxy(proxyConfig(proxyUrl));
        await store.closeAllConnections();
        await store.clearHostResolverCache();
      }));
      return;
    }
    const results = await Promise.allSettled(managedSessions().map(s => applySessionRoute(s,url)));
    if (results.some(r=>r.status === 'rejected')) throw Error('Route unavailable');
  }
});

// Privileged IPC belongs to the top frame of our own local UI only.
function fromShell(event) {
  const ws = winStateFor(event.sender);
  return ws && ws.win.webContents === event.sender &&
    event.senderFrame === event.sender.mainFrame && event.senderFrame.url === shellURL;
}
function handle(channel, handler) {
  ipcMain.handle(channel, (event, ...args) => {
    if (!fromShell(event)) throw Error('Unauthorized window');
    if (isScreenLocked && /^(?:pin:|profiles:(?:create|delete|update|set-|unlock-|get-)|tabs:restore|screenshot:|vpn:|tor:|vault:set-mode)/.test(channel)) {
      return {ok:false,error:'Unlock the profile first'};
    }
    return handler(event,...args);
  });
}
function listen(channel, handler) {
  ipcMain.on(channel, (event,...args) => {
    if (fromShell(event)) handler(event,...args);
  });
}


// ── state ─────────────────────────────────────────────────────────────────────
let mainWindow = null;
// Multi-window registry — every BrowserWindow (primary, "New Window", and
// per-profile windows) gets an entry: { win, profile, partitions, tabViews }.
//  - profile: null for windows bound to the globally active profile;
//    a fixed {uuid,name,color} snapshot for isolated profile windows.
//  - partitions: Map(container → partition). Global windows share PARTITIONS;
//    profile windows get namespaced in-memory partitions (full isolation).
//  - tabViews: Map(tabId → WebContentsView), per window (tab ids are
//    renderer-generated and may collide across windows).
const windows = new Map();
// Namespaced partitions of currently-open profile windows — included in
// managedSessions() so panic/wipe/proxy changes cover them.
const extraPartitions = new Set();

function winStateFor(webContents) {
  const win = BrowserWindow.fromWebContents(webContents);
  return win ? windows.get(win.id) : null;
}

// The grip belongs to the local shell. Keep it reachable across monitors,
// including displays positioned to the left of the primary display.
listen('window:move',(event,x,y)=>{
  const win=winStateFor(event.sender).win;
  if (![x,y].every(n=>Number.isInteger(n) && Math.abs(n)<100000) ||
      win.isDestroyed() || win.isFullScreen() || win.isMaximized() || !win.isMovable()) return;
  const [width]=win.getSize();
  const point={x:x+width-28,y:y+22};
  const area=require('electron').screen.getDisplayNearestPoint(point).workArea;
  win.setPosition(Math.max(area.x-width+56,Math.min(x,area.x+area.width-width)),
    Math.max(area.y,Math.min(y,area.y+area.height-40)));
});

listen('window:resize',(event,width,height)=>{
  const win=winStateFor(event.sender).win;
  if (![width,height].every(n=>Number.isInteger(n) && Math.abs(n)<100000) ||
      win.isDestroyed() || win.isFullScreen() || win.isMaximized() || !win.isResizable()) return;
  const [minWidth,minHeight]=win.getMinimumSize();
  const area=require('electron').screen.getDisplayMatching(win.getBounds()).workArea;
  win.setSize(Math.max(minWidth,Math.min(width,area.width)),Math.max(minHeight,Math.min(height,area.height)));
});

// Reverse lookup: which window owns the tab hosting this webContents?
function winStateForTabContents(webContents) {
  for (const ws of windows.values()) {
    for (const view of ws.tabViews.values()) {
      if (view.webContents === webContents) return ws;
    }
  }
  return null;
}

// Send to every window bound to the globally active profile (profile === null)
function sendGlobalProfileWindows(channel, payload) {
  for (const ws of windows.values()) {
    if (!ws.profile && !ws.win.isDestroyed()) ws.win.webContents.send(channel, payload);
  }
}

// Send to every open window (used for app-global state like vault mode)
function broadcast(channel, payload) {
  for (const ws of windows.values()) {
    if (!ws.win.isDestroyed()) ws.win.webContents.send(channel, payload);
  }
}

// Close all isolated profile windows (panic / ghost mode — no real-profile
// data may stay visible in a secondary window)
function closeProfileWindows() {
  for (const ws of [...windows.values()]) {
    if (ws.profile) { try { ws.win.close(); } catch {} }
  }
}
let vaultMode = 'locked'; // matches Settings "Default Vault State" default; renderer pushes saved value at boot
let vaultTimedExpiry = null;   // epoch ms for timed mode expiry
let vaultTimedTimer = null;    // NodeJS.Timeout for timed auto-revoke
let activeProfileUuid = null;
let activeProfileKey = null;  // key of the active profile (PIN-derived keys only exist post-unlock)
let activeProfileIsDecoy = false;
let activeProfileHasPin = false; // PIN-less profiles must never be PIN-locked (unlockable = panic-wipe trap)
let activeProfileName = '';
let activeProfileColor = '';
let isScreenLocked = false; // true while PIN overlay is up
let tabSnapshotManager = null;
let wipeOnQuit = false;          // set by settings:wipe-on-quit IPC
let trackerBlockEnabled = true;
let linkSanitiserEnabled = true; // set by settings:link-sanitiser IPC
let redirectBlockEnabled = true; // set by settings:redirect-block IPC
let httpsOnlyEnabled = true;     // set by settings:https-only IPC
let autoLockOnSleep = true;      // set by settings:auto-lock IPC — PIN overlay on system sleep/lock
let reportResetOnWipe = true;    // set by settings:report-reset IPC — reset privacy counters on wipe
let contentProtectionEnabled = true; // set by security:set-content-protection IPC — applies to ALL windows
let profileSwitchInProgress = false; // guard against concurrent profile switches
// Notification queue — stores {title, body} entries while screen is locked
const notificationQueue = [];

// Only an opted-in main document can signal an alert. Native site and
// worker permissions remain denied, so previews cannot bypass redaction.
const { createPrivateAlerts, isDiscord, discordDetails } = require('./privacy/private-alerts');
const { artworks, tones, defaultStyle, resolveStyle, notificationStyle } = require('./privacy/alert-styles');
const { createDesktopAlert } = require('./privacy/desktop-alert');
const desktop = createDesktopAlert();
const canIllustrate = process.platform === 'darwin';
const alerts = createPrivateAlerts({ Notification, desktop, burstLimit:discordWorkspace ? discord.slots.length : 10 });
const alertTabs = new Map();
let power=null, nextReconnect=0;
let alertDefault = defaultStyle();
let alertPrefs = {enabled:false, locked:false, previews:true, toneForSilent:true, illustrated:canIllustrate, ...alertDefault};
let retainedRoute = false;
let workspacePrefs = discord.preferences();
let workspaceParts = null;
// A launch preference can be applied only after the profile is unlocked.
let launchLayout = discordWorkspace && process.argv.find(arg=>/^--discord-layout=(one|four)$/.test(arg));
const inbox = discord.createInbox();
// A local launch can prefill a destination once. Never accept a token via
// command-line arguments, environment or a deep link. No send or save on launch.
let setupChat = process.argv.includes('--setup-telegram') &&
  /^-?[1-9]\d{0,15}$/.test(process.env.RAM_TELEGRAM_CHAT_ID || '') ? process.env.RAM_TELEGRAM_CHAT_ID : '';
delete process.env.RAM_TELEGRAM_CHAT_ID;
let telegramStore;
function telegramAllowed() {
  return profileSessionReady() && !!telegramStore && !networkStatus().blocked &&
    (!alertsLocked() || alertPrefs.locked) &&
    (ghost.phase!=='connected' || appliedRoutes.get(telegramStore)===ghost.endpoint);
}
const telegram = require('./privacy/telegram').createRelay({
  fetch:(url,options)=>telegramStore.fetch(url,options),
  online:()=>net.isOnline(),
  canSend:telegramAllowed,
  notify:message=>{
    if (!isScreenLocked && !desktop.locked()) sendGlobalProfileWindows('telegram:status',message);
  }
});
function telegramState(ws) {
  if (!ws || ws.profile || ws.win.isDestroyed() || isScreenLocked || !profileSessionReady() || desktop.locked()) return null;
  return {owner:activeProfileUuid,lockedAlerts:alertPrefs.locked,...telegram.state()};
}
handle('telegram:setup',e=>{
  if (!setupChat || !telegramState(winStateFor(e.sender)) || BrowserWindow.fromWebContents(e.sender)!==mainWindow) return '';
  const chat=setupChat;
  setupChat='';
  return chat;
});
handle('telegram:get',e=>telegramState(winStateFor(e.sender)));
handle('telegram:manage',(e,action,input)=>{
  const ws=winStateFor(e.sender);
  const current=()=>{
    const state=telegramState(ws);
    return state && input?.owner===state.owner && input.revision===state.revision;
  };
  const stale={ok:false,error:'Settings changed. Reopen Notifications and try again.'};
  if (!current()) return stale;
  if (action==='test') {
    const parsed=telegram.parse(input);
    return parsed.ok ? telegram.test(parsed.value) : parsed;
  }
  if (action!=='save' && action!=='remove') return stale;
  return pinGuard.queue(async()=>{
    if (!current()) return stale;
    const parsed=action==='remove' ? {ok:true,value:null} : telegram.parse(input);
    if (!parsed.ok) return parsed;
    const key=activeProfileKey;
    const stored=await profileManager.readPrefs(input.owner,key);
    if (!current() || !Object.keys(stored).length) return stale;
    if (parsed.value) stored.telegram=parsed.value;
    else delete stored.telegram;
    telegram.stop();
    try {
      await profileManager.writePrefs(input.owner,stored,key);
    } catch {return {ok:false,error:'Could not save Telegram settings.'};}
    if (input.owner!==activeProfileUuid) return stale;
    telegram.configure(parsed.value);
    updatePreviewMode();
    updatePower();
    sendGlobalProfileWindows('telegram:changed');
    return {ok:true,state:telegramState(ws)};
  });
});
function inboxChanged() {
  if (!discordWorkspace) return;
  const hidden=isScreenLocked || desktop.locked() || !profileSessionReady();
  for (const ws of windows.values()) {
    if (ws.profile || ws.win.isDestroyed()) continue;
    ws.win.webContents.send('discord:inbox-changed',hidden ? null :
      {unread:inbox.unread(),badges:inbox.badges(ws.tabViews)});
  }
}
function clearInbox() {
  inbox.clear();
  inboxChanged();
}
function workspaceState(ws) {
  if (!discordWorkspace || !alertState(ws).writable || desktop.locked()) return null;
  return {...workspacePrefs,owner:activeProfileUuid,index:ws.part,extraNumber:ws.extraNumber,
    divided:workspaceParts?.length===4,unread:inbox.unread(),badges:inbox.badges(ws.tabViews)};
}
handle('discord:workspace',e=>workspaceState(winStateFor(e.sender)));
handle('discord:configure',(e,value)=>pinGuard.queue(async()=>{
  const ws = winStateFor(e.sender);
  const valid = ()=>workspaceState(ws) && value?.owner===activeProfileUuid && !ws.win.isDestroyed();
  if (!valid()) return null;
  const key = activeProfileKey;
  const stored = await profileManager.readPrefs(value.owner,key);
  if (!valid() || !Object.keys(stored).length) return null;
  const next = {...workspacePrefs};
  if (typeof value.split==='boolean') next.split=value.split;
  if (typeof value.macHistory==='boolean') next.macHistory=value.macHistory;
  if (discord.slots.some(s=>s.id===value.id)) {
    next.labels={...next.labels,[value.id]:value};
  }
  const clean=discord.preferences(next);
  await profileManager.writePrefs(value.owner,{...stored,workspace:clean},key);
  if (value.owner!==activeProfileUuid) return null;
  if (workspacePrefs.macHistory && !clean.macHistory) alerts.clear();
  workspacePrefs=clean;
  sendGlobalProfileWindows('discord:workspace-changed');
  return workspaceState(ws);
}));
handle('discord:inbox',(e,action,id)=>{
  const ws=winStateFor(e.sender);
  if (!workspaceState(ws)) return null;
  if (action==='seen') {
    const view=ws.tabViews.get(id);
    if (!view) return false;
    inbox.seen(view);
    inboxChanged();
    return true;
  }
  if (action==='open') {
    const ok=inbox.open(id);
    inboxChanged();
    return ok;
  }
  if (action==='read') { inbox.read(); inboxChanged(); }
  if (action==='clear') { alerts.clear(); clearInbox(); }
  return inbox.list();
});

function profileSessionReady() {
  return !!activeProfileKey && !activeProfileIsDecoy && !profileSwitchInProgress &&
    !panicPromise && !resetting && !quitting;
}
function updatePower() {
  if (!power) return;
  const relay=telegram.state();
  const eligible=profileSessionReady() && [...alertTabs.keys()].some(wc=>eligibleDiscordTab(wc));
  const restored=power.update({
    mode:alertPrefs.powerMode || 'off',eligible,
    permitted:!isScreenLocked || alertPrefs.locked,
    telegramDetails:relay.enabled && relay.lockedMode!=='private' && alertPrefs.locked,
    online:net.isOnline(),blocked:networkStatus().blocked
  });
  if (restored) telegram.resume();
}
function recoverNotifications(wake) {
  updatePower();
  if (wake) telegram.resume();
  if (!power?.state().active || !net.isOnline() || proxyUrl || routingError || changingRoute ||
      ghost.phase!=='blocked' || Date.now()<nextReconnect) return;
  // Only retry a saved CyberGhost route. Never fall back to a direct connection.
  const country=ghost.status().reconnect;
  if (!country || (isScreenLocked && !retainedRoute)) return;
  nextReconnect=Date.now()+60000;
  ghost.connect(country).then(()=>{updatePower();telegram.resume();}).catch(()=>{});
}
function alertState(ws) {
  const writable = !!ws && !ws.profile && !isScreenLocked && profileSessionReady();
  return {
    writable, enabled:writable && alertPrefs.enabled, locked:writable && alertPrefs.locked,
    previews:writable && alertPrefs.previews,
    powerMode:writable ? alertPrefs.powerMode || 'off' : 'off',
    power:writable ? power?.state() : null,
    toneForSilent:writable && alertPrefs.toneForSilent,
    connected:writable && [...alertTabs.keys()].some(wc=>eligibleDiscordTab(wc) &&
      wc.getURL().startsWith('https://discord.com/channels/')),
    canIllustrate, illustrated:writable && alertPrefs.illustrated,
    owner:writable ? activeProfileUuid : null, artworks, tones,
    ...resolveStyle(writable ? alertPrefs : null)
  };
}
function notifyAlertPrefs() {
  updatePower();
  sendGlobalProfileWindows('telegram:changed');
  if (discordWorkspace) sendGlobalProfileWindows('discord:workspace-changed');
  for (const ws of windows.values()) {
    if (!ws.win.isDestroyed()) ws.win.webContents.send('private-alert:changed', alertState(ws));
  }
}
function eligibleDiscordTab(wc) {
  if (!alertPrefs.enabled || !wc || wc.isDestroyed() || !profileSessionReady()) return;
  const ws = winStateForTabContents(wc);
  if (!ws || ws.profile || ws.win.isDestroyed() || !isDiscord(wc.getURL())) return;
  const entry = [...ws.tabViews].find(([,view]) => view.webContents === wc);
  if (!entry || entry[1].__ramPartition === PARTITIONS.get('finance')) return;
  return {ws, tabId:entry[0]};
}
function alertsLocked() { return isScreenLocked || desktop.locked(); }
function canPreviewAlerts() {
  return alertPrefs.enabled && alertPrefs.previews && !alertsLocked() && profileSessionReady();
}
// Only the main process sees the Telegram-only copy. The card, native
// notification, shell and inbox receive the separate local preview below.
function needAlertText() {
  if (!alertsLocked()) return canPreviewAlerts();
  const relay=telegram.state();
  return alertPrefs.locked && relay.enabled && relay.lockedMode==='full' && profileSessionReady();
}
function updatePreviewMode() { setPreviewMode(needAlertText()); }
function setPreviewMode(previews, enabled = alertPrefs.enabled) {
  for (const wc of alertTabs.keys()) {
    if (!wc.isDestroyed()) wc.send('private-alert:mode',{enabled,previews});
  }
}
function registerDiscordTab(wc,frame) {
  if (alertTabs.get(wc)?.frame !== frame) alertTabs.set(wc,{frame});
  updatePower();
}
function enableOpenDiscordTabs() {
  for (const ws of windows.values()) {
    for (const {webContents:wc} of ws.tabViews.values()) {
      if (!eligibleDiscordTab(wc)) continue;
      registerDiscordTab(wc,wc.mainFrame);
      wc.send('private-alert:enable');
    }
  }
}
function forgetAlertTab(wc) {
  if (!alertTabs.delete(wc)) return;
  updatePower();
  if (retainedRoute && !alertTabs.size) {
    retainedRoute = false;
    if (isScreenLocked) ghost.stop().catch(()=>{});
  }
}
function resetAlerts() {
  telegram.stop();
  clearInbox();
  alerts.clear();
  setPreviewMode(false,false);
  alertTabs.clear();
  updatePower();
  retainedRoute = false;
  sendGlobalProfileWindows('private-alert:event',{clear:true});
}
function discordSignal(e) {
  if (!e.senderFrame || e.senderFrame !== e.sender.mainFrame || !isDiscord(e.senderFrame.url)) return;
  return eligibleDiscordTab(e.sender);
}
ipcMain.on('private-alert:allowed', e => {
  // The preload needs the permission synchronously before the site initializes.
  const tab = !isScreenLocked && discordSignal(e);
  if (tab) registerDiscordTab(e.sender,e.senderFrame);
  e.returnValue = tab ? {previews:needAlertText()} : null;
});
ipcMain.on('private-alert:signal', (e,payload) => {
  const tab = discordSignal(e);
  const registration = alertTabs.get(e.sender);
  if (!tab || registration?.frame !== e.senderFrame || (isScreenLocked && !alertPrefs.locked)) return;
  // Discord applies server and channel overrides before requesting a notification.
  // The account-wide unread badge cannot tell us which channel changed.
  showDiscordAlert(tab,e.sender,registration,payload);
});
// Exercise two real tab registrations without interacting with Discord or
// running page scripts. The renderer cannot supply notification content.
function discordPair(id) {
  const targets = new Map();
  for (const [wc,registration] of alertTabs) {
    const tab = eligibleDiscordTab(wc);
    if (!tab || registration.frame!==wc.mainFrame) continue;
    const slot = discord.slots.find(s=>tab.ws.partitions.get(s.id)===tab.ws.tabViews.get(tab.tabId).__ramPartition);
    if (slot) targets.set(slot.id,{tab,wc,registration});
  }
  const first=id===undefined ? targets.values().next().value : targets.get(id);
  if (!first || targets.size<2) return null;
  const second=[...targets.values()].find(t=>t.tab.ws!==first.tab.ws) ||
    [...targets.values()].find(t=>t!==first);
  return [first,second];
}
function samplePair(pair,mode) {
  return pair.map(({tab,wc,registration},i)=>showDiscordAlert(tab,wc,registration,
    {title:'Test alert '+(i+1),body:'Sample notification from RAM Browser.'},mode));
}
// Only a native menu choice can trigger this operation. Neither content nor
// destination is supplied by a web page or a launch argument.
let testingTelegram=false;
async function testTelegramAndLock(win) {
  const ws=win && windows.get(win.id);
  if (testingTelegram || !workspaceState(ws)) return;
  testingTelegram=true;
  const report=message=>{
    if (process.argv.includes('--discord-startup-summary')) console.info('RAM pair · '+message);
  };
  const explain=message=>{
    report(message);
    if (workspaceState(ws)) return dialog.showMessageBox(win,{message,buttons:['OK']});
  };
  try {
    const {revision,enabled}=telegram.state();
    if (!enabled) return await explain('Save a bot and enable forwarding in Settings → Telegram first.');
    if (!activeProfileHasPin || !alertPrefs.locked)
      return await explain('Set a PIN and enable alerts while RAM is locked in Settings → Notifications first.');
    if (!telegramAllowed()) return await explain('RAM routing is blocking Telegram. Check your connection.');
    const pair=discordPair();
    if (!pair) return await explain('Wait for two Discord tabs to finish loading and try again.');
    const epoch=sessionEpoch;
    const current=locked=>sessionEpoch===epoch+Number(locked) && isScreenLocked===locked &&
      !desktop.locked() && activeProfileHasPin && alertPrefs.locked && telegramAllowed() &&
      telegram.state().revision===revision && pair.every(({wc,registration})=>
        eligibleDiscordTab(wc) && alertTabs.get(wc)===registration && wc.mainFrame===registration.frame);
    const {response}=await dialog.showMessageBox(win,{
      message:'Send two test alerts, then lock RAM and send two more?',
      detail:'The saved Telegram chat will receive two samples using your unlocked settings and two using your locked settings. Leave RAM locked for at least 10 seconds. Your Discord chats stay untouched.',
      buttons:['Test and Lock','Cancel'],defaultId:1,cancelId:1
    });
    if (response!==0) return;
    for (const locked of [false,true]) {
      if (locked) {
        // Let the first cards display and unrelated alerts drain before lock.
        await new Promise(resolve=>setTimeout(resolve,4500));
        if (!current(false) || !telegram.idle()) return await explain('Test stopped before lock. RAM or its delivery queue changed.');
        lockGlobal('manual');
        await new Promise(resolve=>setTimeout(resolve,700));
      }
      if (!current(locked) || !telegram.idle()) return await explain('Test stopped. Check the session and delivery queue.');
      const results=await Promise.all(samplePair(pair,'telegram-test'));
      const ok=results.every(Boolean);
      report((locked?'locked':'unlocked')+' · '+(ok?'2 accepted':'delivery unconfirmed'));
      if (!ok) {
        if (current(locked)) await explain(telegram.state().status || 'Telegram did not confirm the test.');
        return;
      }
    }
  } finally {
    testingTelegram=false;
  }
}
handle('discord:test-pair',(e,id)=>{
  if (!workspaceState(winStateFor(e.sender)) || !alertPrefs.enabled || typeof id!=='string') return false;
  const pair=discordPair(id);
  if (!pair) return false;
  samplePair(pair,'local');
  return true;
});
function showDiscordAlert(tab, wc, registration, payload, mode='normal') {
  const {ws,tabId} = tab;
  const valid = () => alertTabs.get(wc) === registration && !!eligibleDiscordTab(wc);
  const locked=alertsLocked();
  const previews = !locked && canPreviewAlerts();
  const text = previews || needAlertText() ? discordDetails(payload,mode==='normal' ? wc.getTitle() : '') : null;
  const details = previews ? text : null;
  if (previews && !details) return;
  const illustrated = desktop.available(alertPrefs);
  const slot = discordWorkspace && discord.slots.find(s=>ws.partitions.get(s.id)===ws.tabViews.get(tabId)?.__ramPartition);
  const custom = slot && workspacePrefs.labels[slot.id];
  const style = slot && previews ? {...alertPrefs,...resolveStyle(custom,alertPrefs)} : alertPrefs;
  const windowNumber = ws.extraNumber || (ws.part ?? 0)+1;
  const source = slot ? 'Window '+windowNumber+' · '+(custom?.name || slot.short) : '';
  if (slot && details) details.source = source;
  const delivery = mode!=='local' && (!locked || alertPrefs.locked) && telegram.forward({
    source:source ? 'Discord · '+source : 'Discord notification',
    heading:text?.heading,detail:text?.detail,locked,redacted:!locked && !previews
  },mode==='telegram-test');
  const open = () => {
    const owner=valid() && eligibleDiscordTab(wc);
    if (!owner) return false;
    const win=owner.ws.win;
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
    if (!isScreenLocked) win.webContents.send('private-alert:open',owner.tabId);
    return true;
  };
  const view=ws.tabViews.get(tabId);
  const viewing=!isScreenLocked && !desktop.locked() && ws.win.isFocused() &&
    ws.win.contentView.children.includes(view);
  const entry = slot && inbox.add({
    source,art:style.art,heading:details?.heading || 'Private notification',detail:details?.detail || ''
  },open,viewing ? null : view);
  if (entry) inboxChanged();
  ws.win.webContents.send('private-alert:event',{
    art:style.art,desktop:illustrated,details:illustrated ? null : details
  });
  alerts.show({
    style, details, silent:payload?.silent === true && !alertPrefs.toneForSilent,
    stack:!!slot, companion:!!slot && workspacePrefs.macHistory,
    focus() {
      if (!entry || isScreenLocked) return open();
      inbox.open(entry.id);
      inboxChanged();
    },
    failed() {
      if (valid() && !isScreenLocked) eligibleDiscordTab(wc)?.ws.win.webContents.send('private-alert:event',{failed:true});
    }
  });
  return delivery;
}
handle('private-alert:get', e => alertState(winStateFor(e.sender)));
handle('private-alert:set', (e, value) => pinGuard.queue(async () => {
  const ws = winStateFor(e.sender);
  if (!ws || !alertState(ws).writable || typeof value?.enabled !== 'boolean' ||
      typeof value.locked !== 'boolean') throw Error('Unlock a regular profile first.');
  if ((value.owner !== undefined && value.owner !== activeProfileUuid) ||
      (value.toneForSilent !== undefined && typeof value.toneForSilent !== 'boolean') ||
      (value.previews !== undefined && typeof value.previews !== 'boolean') ||
      (value.powerMode !== undefined && !['off','ac','always'].includes(value.powerMode)) ||
      (value.illustrated !== undefined && typeof value.illustrated !== 'boolean') ||
      (value.art !== undefined && !artworks.includes(value.art)) ||
      (value.tone !== undefined && !tones.includes(value.tone))) throw Error('Invalid profile or alert style.');
  const prefs = {
    enabled:value.enabled, locked:value.enabled && value.locked,
    powerMode:value.reset===true || !value.enabled ? 'off' : value.powerMode ?? alertPrefs.powerMode ?? 'off',
    toneForSilent:value.reset === true || (value.toneForSilent ?? alertPrefs.toneForSilent),
    previews:value.reset === true || (value.previews ?? alertPrefs.previews),
    illustrated:canIllustrate && (value.reset === true || (value.illustrated ?? alertPrefs.illustrated)),
    ...(value.reset === true ? alertDefault : resolveStyle(value,alertPrefs))
  };
  const uuid = activeProfileUuid;
  const key = activeProfileKey;
  const stored = await profileManager.readPrefs(uuid,key);
  if (!Object.keys(stored).length || uuid !== activeProfileUuid || !alertState(ws).writable) {
    throw Error('Unable to save alert settings.');
  }
  if (value.reset===true) delete stored.telegram;
  await profileManager.writePrefs(uuid,{...stored,privateAlerts:prefs},key);
  if (uuid === activeProfileUuid) {
    if (!prefs.enabled && (alertPrefs.enabled || value.reset)) resetAlerts();
    if (value.reset===true) {
      telegram.configure(null);
      sendGlobalProfileWindows('telegram:changed');
    }
    if ((!prefs.previews && alertPrefs.previews) || (!prefs.locked && alertPrefs.locked)) telegram.stop();
    const activating = prefs.enabled && !alertPrefs.enabled;
    if (prefs.illustrated !== alertPrefs.illustrated || prefs.previews !== alertPrefs.previews) {
      alerts.clear();
      if (!prefs.previews) clearInbox();
      sendGlobalProfileWindows('private-alert:event',{clear:true});
    }
    alertPrefs = prefs;
    if (activating && !isScreenLocked) enableOpenDiscordTabs();
    updatePreviewMode();
    notifyAlertPrefs();
  }
  return alertState(ws);
}));
handle('private-alert:test', e => {
  const ws = winStateFor(e.sender);
  if (!alertState(ws).writable) return false;
  return alerts.show({
    test:true, style:alertPrefs,
    focus() { if (!ws.win.isDestroyed()) ws.win.show(); },
    failed() { if (!ws.win.isDestroyed()) ws.win.webContents.send('private-alert:event',{failed:true}); }
  });
});

// Per-origin vault grant tracking — maps origin → Set<tabId>
// When a tab closes, its origin is removed. If no tabs remain for that origin,
// the grant is effectively revoked for subsequent permission requests.
const vaultGrantedOrigins = new Map(); // origin → Set<tabId>

let vaultEpoch = 0;

function stopGrantedMedia() {
  vaultEpoch++;
  const granted = new Set([...vaultGrantedOrigins.values()].flatMap(ids => [...ids]));
  vaultGrantedOrigins.clear();
  // Revoking permission alone does not terminate an existing MediaStream.
  // Unload only granted documents. Leave a retryable tab at the same URL.
  for (const ws of windows.values()) {
    for (const [tabId, view] of ws.tabViews) {
      if (!granted.has(ws.win.id + ':' + tabId)) continue;
      const url = view.webContents.getURL();
      destroyTabView(ws, tabId);
      if (!ws.win.isDestroyed()) ws.win.webContents.send('tabview:fail-load', {
        tabId, url, errorCode:'vault-locked', errorDescription:'Media access ended. Reload to reopen this page.'
      });
    }
  }
}

function recordVaultGrant(tabId, origin) {
  if (!origin) return;
  try {
    const o = new URL(origin).origin;
    if (!vaultGrantedOrigins.has(o)) vaultGrantedOrigins.set(o, new Set());
    vaultGrantedOrigins.get(o).add(tabId);
  } catch {}
}

function revokeVaultGrant(tabId) {
  for (const [origin, tabSet] of vaultGrantedOrigins) {
    tabSet.delete(tabId);
    if (tabSet.size === 0) vaultGrantedOrigins.delete(origin);
  }
}

// ── privacy report counters ───────────────────────────────────────────────────
const MAX_SANITISED_SAMPLES = 100;

const privacyReport = {
  sanitised: 0,      // tracking params stripped from URLs
  blocked: 0,        // requests cancelled by kill switch or finance hardening
  mediaBlocked: 0,   // camera/mic permission requests denied
  requests: 0,       // total requests seen
  sanitisedSamples: [] // [{host, paramsRemoved}] capped at MAX_SANITISED_SAMPLES
};

function resetPrivacyReport() {
  privacyReport.sanitised = 0;
  privacyReport.blocked = 0;
  privacyReport.mediaBlocked = 0;
  privacyReport.requests = 0;
  privacyReport.sanitisedSamples = [];
}

function getPrivacyReport() {
  return { ...privacyReport };
}

// ── chromium flags ────────────────────────────────────────────────────────────
if (!discordWorkspace) app.setName('RAM Browser');
app.commandLine.appendSwitch('disable-features', 'AutofillServerCommunication,BatteryStatusManager,WebXR,GenericSensor');
app.commandLine.appendSwitch('dns-prefetch-disable');
app.commandLine.appendSwitch('force-webrtc-ip-handling-policy', 'disable_non_proxied_udp');

function networkStatus() {
  return routeStatus({ ghost, proxyUrl, requireProxy, enforceProxy, changingRoute, routingError });
}

function managedSessions() {
  const stores=[...PARTITIONS.values(), ...extraPartitions].map(partition => session.fromPartition(partition));
  if (telegramStore) stores.push(telegramStore);
  return stores;
}

function validProxy(raw) {
  try {
    if (typeof raw !== 'string') return false;
    const url = new URL(raw);
    return ['socks5:', 'socks4:', 'http:', 'https:'].includes(url.protocol) &&
      !url.username && !url.password && !!url.hostname && !url.search && !url.hash &&
      ['', '/'].includes(url.pathname) && !/[,;=\s]/.test(raw) && raw === url.protocol + '//' + url.host;
  } catch { return false; }
}
const proxyConfig = url => url ? { mode: 'fixed_servers', proxyRules: url } : { mode: 'direct' };
if (proxyUrl && !validProxy(proxyUrl)) { routingError = true; proxyUrl = ''; }

async function changeRoute(url) {
  if (ghost.phase !== 'idle') return {ok:false,error:'Disconnect CyberGhost first.'};
  if (changingRoute) return { ok:false, error:'Route change in progress' };
  if (url && !validProxy(url)) return { ok:false, error:'Use scheme://host:port with no credentials or path.' };
  changingRoute = true;
  try {
    const changes = await Promise.allSettled(managedSessions().map(async s => {
      await s.setProxy(proxyConfig(url));
      await s.closeAllConnections();
      await s.clearHostResolverCache();
    }));
    routingError = changes.some(r => r.status === 'rejected');
    if (routingError) return { ok:false, error:'Routing failed. Browsing is blocked until you reconfigure.' };
    proxyUrl = url;
    return { ok:true };
  } finally {
    changingRoute = false;
    broadcast('network:status',networkStatus());
  }
}

function recordSanitisedUrl(original, cleaned) {
  privacyReport.sanitised++;
  if (privacyReport.sanitisedSamples.length >= MAX_SANITISED_SAMPLES) return;
  try {
    const url = new URL(original);
    const remaining = new Set(new URL(cleaned).searchParams.keys());
    const paramsRemoved = [...url.searchParams.keys()].filter(key => !remaining.has(key));
    if (paramsRemoved.length) privacyReport.sanitisedSamples.push({ host: url.hostname, paramsRemoved });
  } catch {} // A malformed sample must not affect navigation.
}

async function configureSession(targetSession, partition = '') {
  // Reapply the current route when returning to a dormant profile.
  if (ghost.endpoint) await applySessionRoute(targetSession,ghost.endpoint);
  else await targetSession.setProxy(proxyConfig(proxyUrl));
  if (targetSession.__ramConfigured) return;
  targetSession.__ramConfigured = true;

  // In-memory partitions (no `persist:` prefix) have no storagePath, so the
  // partition name must be passed in explicitly — never derived from paths.
  // Suffix match covers both global ('ram-finance') and profile-window
  // namespaced ('ram-p<uuid8>-finance') partitions.
  const isFinance = partition.endsWith('-finance');
  const containerName = partition.slice(partition.lastIndexOf('-') + 1);

  // Resolve the window that owns this partition (for dialogs/IPC). Prefers the
  // focused window when it holds the partition (global partitions are shared
  // by the primary and any "New Window" siblings).
  const ownerWindow = () => {
    const focused = BrowserWindow.getFocusedWindow();
    const focusedState = focused ? windows.get(focused.id) : null;
    if (focusedState && [...focusedState.partitions.values()].includes(partition)) return focused;
    for (const ws of windows.values()) {
      if (!ws.win.isDestroyed() && [...ws.partitions.values()].includes(partition)) return ws.win;
    }
    return mainWindow && !mainWindow.isDestroyed() ? mainWindow : null;
  };

  // Strip Electron from the user-agent so sites don't detect/block Electron
  const rawUA = targetSession.getUserAgent();
  const cleanUA = rawUA.replace(/\s*Electron\/[\d.]+/, '');
  targetSession.setUserAgent(cleanUA);

  targetSession.setSpellCheckerEnabled(false);

  function mediaKey(wc, origin) {
    const ws = winStateForTabContents(wc);
    if (!ws || isFinance || isScreenLocked || activeProfileIsDecoy || vaultMode === 'locked') return;
    const tab = [...ws.tabViews].find(([,v]) => v.webContents === wc);
    if (!tab || !origin) return;
    try {
      const site = new URL(origin);
      if (site.protocol !== 'https:' || site.origin !== new URL(wc.getURL()).origin) return;
      return { id: ws.win.id + ':' + tab[0], origin: site.origin, ws };
    } catch { return; }
  }
  targetSession.setPermissionRequestHandler(async (wc, permission, callback, details) => {
    if (permission !== 'media') return callback(false);
    const epoch = vaultEpoch;
    const key = mediaKey(wc, details.requestingUrl);
    let allow = false;
    if (key && details.isMainFrame !== false) {
      try {
        const result = await dialog.showMessageBox(key.ws.win, {
          type:'question', buttons:['Block','Allow'], cancelId:0, defaultId:0,
          message: 'Allow ' + key.origin + ' to use the camera or microphone in this tab?',
          detail: 'Locking the vault or reaching the time limit unloads this page to stop the devices. Save any work first.'
        });
        allow = result.response === 1 && epoch === vaultEpoch && mediaKey(wc, key.origin)?.id === key.id;
        if (allow) recordVaultGrant(key.id, key.origin);
      } catch {}
    }
    if (!allow) privacyReport.mediaBlocked++;
    callback(allow);
  });
  targetSession.setPermissionCheckHandler((wc, permission, origin) => {
    if (permission !== 'media') return false;
    const key = mediaKey(wc,origin);
    return !!key && !!vaultGrantedOrigins.get(key.origin)?.has(key.id);
  });

  targetSession.webRequest.onBeforeRequest((details, callback) => {
    try {
      // A dormant profile's workers must not keep fetching in the background.
      const lockedDiscord = isScreenLocked && alertPrefs.locked && alertTabs.has(details.webContents) &&
        eligibleDiscordTab(details.webContents) && /^(https|wss):\/\/([a-z0-9-]+\.)*discord\.(com|gg)\//i.test(details.url);
      if (partition.startsWith('persist:') && ((isScreenLocked && !lockedDiscord) || profileSwitchInProgress ||
          panicPromise || quitting || PARTITIONS.get(containerName) !== partition)) return callback({cancel:true});
      privacyReport.requests++;

      const routeMismatch = ghost.phase === 'connected' && appliedRoutes.get(targetSession) !== ghost.endpoint;
      const decision = evaluateRequest(details, {
        suspend: resetting || routeMismatch,
        blocked: networkStatus().blocked,
        isFinance, trackerBlockEnabled, httpsOnlyEnabled, linkSanitiserEnabled, redirectBlockEnabled
      });
      if (decision.cancel) privacyReport.blocked++;
      if (decision.sanitised) recordSanitisedUrl(details.url, decision.redirectURL);
      callback(decision.redirectURL ? { redirectURL: decision.redirectURL } : { cancel: decision.cancel });
    } catch {
      callback({ cancel: true });
    }
  });

  targetSession.on('will-download', (_e, item) => {
    const owner = ownerWindow();
    if (!owner) return item.cancel();
    const filename = path.basename(item.getFilename());
    item.setSaveDialogOptions({ defaultPath: path.join(app.getPath('downloads'),filename) });
    owner.webContents.send('download:start', {filename, total:item.getTotalBytes()});
    item.once('done', (_event,state) => {
      if (!owner.isDestroyed()) owner.webContents.send('download:done',{filename,state});
    });
  });
}

async function preparePartitions(uuid, remember) {
  const next = partitionsFor(uuid, remember);
  await Promise.all([...next.values()].map(name => configureSession(session.fromPartition(name), name)));
  return next;
}

function usePartitions(next, policy) {
  // Existing regular windows all hold a reference to this same map.
  for (const [container, name] of next) PARTITIONS.set(container, name);
  rememberSignIns = policy.remember;
  savedWipeOnQuit = policy.wipeOnQuit;
  wipeIntervalMs = policy.interval;
  scheduleCleanup();
}

function scheduleCleanup() {
  wipeEngine.cancel(activeProfileUuid);
  if (wipeIntervalMs) wipeEngine.schedule(activeProfileUuid, [...PARTITIONS.values()], wipeIntervalMs);
}

async function flushPartition(partition) {
  const store = session.fromPartition(partition);
  store.flushStorageData();
  await store.cookies.flushStore();
}

async function clearPartition(partition) {
  const s = session.fromPartition(partition);
  await s.closeAllConnections();
  await Promise.all([s.clearData(), s.clearAuthCache(), s.clearHostResolverCache()]);
  if (s.isPersistent()) await flushPartition(partition);
}

async function parkPartition(partition) {
  // Keep only site-authorized persistent state across a profile switch.
  const store = session.fromPartition(partition);
  await store.closeAllConnections();
  await store.clearAuthCache();
  await store.clearHostResolverCache();
  await flushPartition(partition);
}

// A PIN-protected profile starts without a decryption key. Wiping its
// saved tabs must still work before the first unlock.
async function clearActiveSnapshot() {
  for (const ws of windows.values()) ws.saved=null;
  if (workspaceParts) for (const part of workspaceParts) part.tabs=[];
  if (tabSnapshotManager) return tabSnapshotManager.clear();
  if (activeProfileUuid) await clearSnapshotFiles(profileManager.profileDir(activeProfileUuid));
}

// Capture the target profile before any asynchronous partition cleanup.
async function clearSavedWindows(uuid,container) {
  if (uuid) orion.clear(profileManager.profileDir(uuid),container);
}

async function clearManagedStorage() {
  resetAlerts();
  sessionEpoch++;
  for (const ws of windows.values()) {
    for (const id of ws.tabViews.keys()) destroyTabView(ws,id);
  }
  await Promise.all([ghost.stop(), ...[...PARTITIONS.values(),...extraPartitions].map(clearPartition),
    clearSavedWindows(activeProfileUuid)]);
}

// ─────────────────────────────────────────────────────────────────────────────
// Profile helpers
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Activate a profile: start its wipe timer, set up tab snapshot, notify renderer.
 */
async function activateProfile(profile, key) {
  const prefs = key ? await profileManager.readPrefs(profile.uuid, key) : {};
  const styleIndex = (await profileManager.listProfiles(true)).findIndex(item => item.uuid === profile.uuid);
  const policy = policyFor(profile, prefs);
  const next = await preparePartitions(profile.uuid, policy.remember);
  if (activeProfileUuid && activeProfileUuid !== profile.uuid) {
    wipeEngine.cancel(activeProfileUuid);
    resetAlerts();
    sessionEpoch++;
    notificationQueue.length = 0;
    await tabSnapshotManager?.flush();
    if (savedWipeOnQuit) pendingQuitWipes.add(activeProfileUuid);
    for (const ws of windows.values()) {
      if (!ws.profile) for (const id of ws.tabViews.keys()) destroyTabView(ws,id);
    }
    await Promise.all([ghost.stop(), ...[...PARTITIONS.values()].map(rememberSignIns ? parkPartition : clearPartition)]);
    sendGlobalProfileWindows('session:reset');
  }
  tabSnapshotManager = null;
  activeProfileUuid = profile.uuid;
  pendingQuitWipes.delete(activeProfileUuid);
  activeProfileKey = key || null;
  telegram.configure(activeProfileIsDecoy ? null : prefs.telegram);
  workspacePrefs=discord.preferences(prefs.workspace);
  if (launchLayout && key && !profile.hidden && !activeProfileIsDecoy && Object.keys(prefs).length) {
    workspacePrefs.split=launchLayout.endsWith('=four');
    await profileManager.writePrefs(profile.uuid,{...prefs,workspace:workspacePrefs},key);
    launchLayout=null;
  }
  workspaceParts=null;
  for (const ws of windows.values()) ws.saved=null;
  alertDefault = defaultStyle(styleIndex);
  alertPrefs = {
    ...resolveStyle(prefs.privateAlerts,alertDefault),
    powerMode:['ac','always'].includes(prefs.privateAlerts?.powerMode) ? prefs.privateAlerts.powerMode : 'off',
    previews:prefs.privateAlerts?.previews !== false,
    toneForSilent:prefs.privateAlerts?.toneForSilent !== false,
    illustrated:canIllustrate && prefs.privateAlerts?.illustrated !== false,
    enabled:prefs.privateAlerts?.enabled === true,
    locked:prefs.privateAlerts?.enabled === true && prefs.privateAlerts.locked === true
  };
  activeProfileName = profile.name || 'Anonymous';
  activeProfileColor = profile.color || '';
  activeProfileHasPin = Boolean(profile.hasPin);
  // Reset vault to locked on every profile switch (feature #56 — prevent bleed)
  setVaultMode('locked');
  // Reset privacy report counters so each profile starts clean
  resetPrivacyReport();

  // Tab snapshot
  if (key) {
    const dir = profileManager.profileDir(profile.uuid);
    tabSnapshotManager = createSnapshotManager(dir, key);
  }

  usePartitions(next, policy);
  notifyStoragePolicy();

  // Notify every window bound to the global profile (isolated profile
  // windows keep their own fixed profile)
  sendGlobalProfileWindows('profile:active', {
    uuid: profile.uuid,
    name: profile.name,
    color: profile.color, hasPin:activeProfileHasPin, pinLength:profile.pinLength
  });

  // Flush queued notifications on profile switch (no-op if locked or decoy)
  if (notificationQueue.length) {
    flushNotificationQueue();
  }
}

function flushNotificationQueue() {
  // Never display anything while locked or in ghost (decoy) mode — spec 6.14.
  // Queued items are retained until a legitimate unlock flushes them.
  if (alertsLocked() || activeProfileIsDecoy) return;
  if (!Notification.isSupported()) { notificationQueue.length = 0; return; }
  while (notificationQueue.length) {
    const { title, body, profileUuid } = notificationQueue.shift();
    // Drop items queued for a different profile — profile A's notifications
    // must never display after switching to profile B.
    if (profileUuid !== activeProfileUuid) continue;
    displayAppNotice(title,body);
  }
}

const NOTIFICATION_QUEUE_MAX = 50;

function displayAppNotice(title,body) {
  try {
    if (desktop.available(alertPrefs)) {
      desktop.show({style:alertPrefs, body, focus:()=>mainWindow?.show(), failed:()=>{}});
    } else new Notification({title,body,...notificationStyle(alertPrefs)}).show();
  } catch {}
}

function sendNotification(title, body) {
  // Ghost (decoy) mode: hard-drop — never queue, never display (spec 6.14).
  if (activeProfileIsDecoy) return;
  const locked=alertsLocked();
  if (!locked || alertPrefs.locked) telegram.forward({
    source:'RAM Browser notification',heading:title,detail:body,
    locked,redacted:!locked && !alertPrefs.previews
  });
  if (locked) {
    notificationQueue.push({ title, body, profileUuid: activeProfileUuid });
    // Bounded queue: drop oldest when full so a chatty page can't grow memory
    if (notificationQueue.length > NOTIFICATION_QUEUE_MAX) notificationQueue.shift();
    return;
  }
  if (Notification.isSupported()) {
    displayAppNotice(title,body);
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Network probe
// ─────────────────────────────────────────────────────────────────────────────

function hardenGuestWebContents(contents, ownerWin = null) {
  contents.setWindowOpenHandler(({ url }) => {
    const target = ownerWin && !ownerWin.isDestroyed() ? ownerWin : mainWindow;
    if (target && !target.isDestroyed() && /^https?:\/\//i.test(url)) {
      target.webContents.send('browser:new-tab-request', url);
    }
    return { action: 'deny' };
  });

  // URL sanitisation (tracking param removal, redirect unwrapping) is handled
  // at the network level by onBeforeRequest, so no will-navigate redirect is needed.
}

// ─────────────────────────────────────────────────────────────────────────────
// Window creation
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Create a browser window.
 *
 * @param {object|null} profile — null: the window is bound to the globally
 *   active profile and shares the global `ram-*` partitions (Chrome "New
 *   Window" semantics: same profile ⇒ same session). Non-null: an ISOLATED
 *   profile window — it gets its own namespaced in-memory partitions
 *   (`ram-p<uuid8>-<container>`), fully separate storage from every other
 *   window. Only PIN-less, non-hidden profiles may be opened this way
 *   (opening via menu must never bypass PIN verification).
 */
async function createBrowserWindow(profile = null, part = null, incoming = null, restored = null) {
  const isPrimary = !profile && !mainWindow && !incoming && !restored;

  // Partition set for this window. Profile windows get namespaced partitions,
  // configured through the exact same hardening path as the global ones.
  let winPartitions;
  if (profile) {
    const ns = `ram-p${profile.uuid + '-' + require('node:crypto').randomUUID()}`;
    winPartitions = new Map(sessionNames.map((c) => [c, `${ns}-${c}`]));
    for (const partition of winPartitions.values()) extraPartitions.add(partition);
    await Promise.all(
      [...winPartitions.values()].map((partition) =>
        configureSession(session.fromPartition(partition), partition)
      )
    );
  } else {
    winPartitions = PARTITIONS;
  }

  const win = new BrowserWindow({
    show: !incoming && !restored,
    width: 1280,
    height: 840,
    // Small enough that macOS Fill & Arrange can tile four windows into
    // screen quadrants on a laptop display (900x620 forced overlap).
    minWidth: 500,
    minHeight: 400,
    movable: true,
    resizable: true,
    // Native macOS traffic lights (with the system Move & Resize / tiling
    // menu) inset into the custom toolbar; no title bar chrome.
    titleBarStyle: 'hidden',
    trafficLightPosition: { x: 14, y: 13 },
    backgroundColor: '#0f0f11',
    // Window icon for Linux/Windows dev runs (macOS ignores this; packaged
    // builds use the platform icon from electron-builder)
    icon: path.join(__dirname, '../assets/ram.png'),
    title: profile ? `RAM Browser — ${profile.name}` : 'RAM Browser',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true
    }
  });

  const winState = {
    incoming, moveReady:false,
    part:discordWorkspace && isPrimary && part===null ? 0 : part,
    win,
    profile: profile ? { uuid: profile.uuid, name: profile.name, color: profile.color } : null,
    partitions: winPartitions,
    tabViews: new Map()
  };
  if (incoming) {
    winState.returnTo=incoming.from;
    assignExtraNumber(winState);
  } else if (restored) {
    winState.saved=restored.saved;
    winState.returnTo=mainWindow.id;
    winState.restoring=true;
    if (restored.number>(workspaceParts?.length || 1) &&
        ![...windows.values()].some(w=>w.extraNumber===restored.number)) winState.extraNumber=restored.number;
    else assignExtraNumber(winState);
    tabTransfer.restoreBounds(require('electron').screen,win,restored.bounds);
  }
  windows.set(win.id, winState);
  win.on('focus',()=>{ winState.focusTime=Date.now(); });
  const savePosition=()=>{
    if (winState.extraNumber && winState.moveReady && !quitting && !resetting && !isScreenLocked &&
        !profileSwitchInProgress && !panicPromise && winState.saved) saveWorkspace();
  };
  win.on('moved',savePosition);
  win.on('resized',savePosition);
  if (isPrimary) mainWindow = win;
  if (part!==null && mainWindow && !mainWindow.isDestroyed()) {
    const [x,y] = mainWindow.getPosition();
    win.setPosition(x+part*24,y+part*24);
  }

  win.webContents.on('will-navigate', event => event.preventDefault());
  win.webContents.on('will-attach-webview', event => event.preventDefault());

  // Screenshot protection. screenshotSecurity is a single-window module
  // (module-level _window) — attach only the primary; secondary windows get
  // the same content-protection guarantee directly.
  if (isPrimary) {
    screenshotSecurity.attach(win, {
      contentProtection: contentProtectionEnabled,
      lockOnSleep: true,
      onLock: (reason) => {
        // Suspend vault permissions on lock regardless of profile type
        setVaultMode('locked');
        // Honor the "Auto-Lock on Sleep" setting for the PIN overlay
        if (!autoLockOnSleep) return;
        // Only PIN-protected profiles get the PIN lock screen: a PIN-less
        // profile has no credential to unlock with — locking it soft-locks
        // the app and 5 failed PIN attempts trigger a panic wipe.
        if (!activeProfileHasPin) return;
        lockGlobal(reason || 'sleep');
      }
    });
  } else {
    try { win.setContentProtection(contentProtectionEnabled); } catch {}
    // screenshotSecurity.attach() only wires focus/blur for the primary
    // window — secondary windows need the same events for the blur overlay.
    win.on('focus', () => {
      if (!win.isDestroyed()) win.webContents.send('window:focus', true);
    });
    win.on('blur', () => {
      if (!win.isDestroyed()) win.webContents.send('window:focus', false);
    });
  }

  win.webContents.setWindowOpenHandler(() => ({action:'deny'}));

  // Right-click context menu for the UI chrome (URL bar, settings inputs, etc.)
  win.webContents.on('context-menu', (_e, params) => {
    const { isEditable, selectionText, editFlags } = params;
    if (!isEditable && !selectionText) return;
    const items = [];
    if (isEditable) {
      if (editFlags.canCut)       items.push({ label: 'Cut',        role: 'cut',       accelerator: 'CmdOrCtrl+X' });
      if (editFlags.canCopy || selectionText) items.push({ label: 'Copy', role: 'copy', accelerator: 'CmdOrCtrl+C' });
      if (editFlags.canPaste)     items.push({ label: 'Paste',      role: 'paste',     accelerator: 'CmdOrCtrl+V' });
      items.push({ type: 'separator' });
      if (editFlags.canSelectAll) items.push({ label: 'Select All', role: 'selectAll', accelerator: 'CmdOrCtrl+A' });
    } else if (selectionText) {
      items.push({ label: 'Copy', role: 'copy', accelerator: 'CmdOrCtrl+C' });
    }
    if (items.length) Menu.buildFromTemplate(items).popup({ window: win });
  });

  // Replay profile:active once the renderer is ready. For global windows the
  // startup activation may predate the window; for profile windows this is
  // how the renderer learns which (fixed) profile it hosts.
  win.webContents.on('did-finish-load', () => {
    if (win.isDestroyed()) return;
    if (winState.profile) {
      win.webContents.send('profile:active', { ...winState.profile });
    } else if (activeProfileUuid) {
      win.webContents.send('profile:active', {
        uuid: activeProfileUuid,
        name: activeProfileName,
        color: activeProfileColor, hasPin:activeProfileHasPin
      });
    }
  });

  // Let the renderer collapse the traffic-light gutter in native fullscreen
  // (the system buttons auto-hide there).
  win.on('enter-full-screen', () => { if (!win.isDestroyed()) win.webContents.send('window:fullscreen', true); });
  win.on('leave-full-screen', () => { if (!win.isDestroyed()) win.webContents.send('window:fullscreen', false); });

  // Cleanup on close: destroy this window's tab views, revoke their vault
  // grants, and (for profile windows) clear the namespaced session storage.
  win.on('closed', () => {
    for (const [tabId, view] of winState.tabViews) {
      forgetAlertTab(view.webContents);
      try { view.webContents.removeAllListeners(); } catch {}
      try { view.webContents.close(); } catch {}
      revokeVaultGrant(`${win.id}:${tabId}`);
    }
    winState.tabViews.clear();
    windows.delete(win.id);
    winState.incoming?.resolve(false);
    if (winState.extraNumber && !quitting && !resetting && !isScreenLocked &&
        !profileSwitchInProgress && !panicPromise && winState.saved && mainWindow) saveWorkspace();
    if (!windows.size) desktop.clear();
    if (winState.profile) {
      const parts = [...winState.partitions.values()];
      Promise.allSettled(parts.map(async (partition) => {
        const s = session.fromPartition(partition);
        await s.clearStorageData();
        await s.clearCache();
        await s.clearAuthCache();
      })).finally(() => {
        for (const partition of parts) extraPartitions.delete(partition);
      });
    }
    if (win === mainWindow) mainWindow = null;
    if (discordWorkspace && ![...windows.values()].some(w=>w.part!==null || w.extraNumber)) workspaceParts=null;
  });

  win.loadFile(path.join(__dirname, '../../phantom-browser-ui.html'));
  return win;
}

function createMainWindow() {
  return createBrowserWindow(null);
}

// Open an isolated window for a profile. Guard: PIN-protected and hidden
// profiles are excluded — a menu click must never bypass PIN/phrase unlock.
async function openProfileWindow(uuid) {
  const profile = await profileManager.getProfile(uuid);
  if (!profile || profile.hasPin || profile.hidden) return null;
  return createBrowserWindow(profile);
}

// ─────────────────────────────────────────────────────────────────────────────
// Tab views (WebContentsView) — one native view per browser tab
// ─────────────────────────────────────────────────────────────────────────────

// Map a renderer-supplied partition (always a global name like 'ram-work')
// to the owning window's partition set. Clamps unknown values to the window's
// default — an arbitrary partition string would create an unconfigured
// session (no tracker blocking, no permission handlers).
function resolvePartitionFor(ws, partition) {
  if ([...ws.partitions.values()].includes(partition)) return partition;
  const container = typeof partition === 'string' && partition.startsWith('ram-')
    ? partition.slice(4)
    : partition;
  return ws.partitions.get(container) || ws.partitions.get('default');
}

function getOrCreateTabView(ws, tabId, partition, initialURL) {
  if (ws.tabViews.has(tabId)) return ws.tabViews.get(tabId);

  const resolvedPartition = resolvePartitionFor(ws, partition);
  const sendWin = (ch, payload) => { if (!ws.win.isDestroyed()) ws.win.webContents.send(ch, payload); };
  // Keep the dedicated Discord documents running even when detached or
  // minimized. Never synthesize focus or reload a page to keep it alive.
  const liveAccount = discordWorkspace && !ws.profile && resolvedPartition!==ws.partitions.get('finance');
  const view = new WebContentsView({
    webPreferences: {
      partition: resolvedPartition,
      backgroundThrottling: !(liveAccount && isDiscord(initialURL)),
      sandbox: true,
      preload: path.join(__dirname, 'tab-preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
    }
  });

  const wc = view.webContents;
  wc.on('did-start-navigation', ({isSameDocument, isMainFrame}) => {
    if (isMainFrame && !isSameDocument) forgetAlertTab(wc);
  });
  wc.on('render-process-gone', () => forgetAlertTab(wc));
  wc.once('destroyed', () => forgetAlertTab(wc));
  view.webContents.setWebRTCIPHandlingPolicy('disable_non_proxied_udp');
  view.webContents.on('will-navigate', (e, url) => {
    if (!/^https?:\/\//i.test(url)) e.preventDefault();
  });
  // Until a replacement document commits, aborted navigations can still
  // leave the previous document using a device.
  view.webContents.on('did-navigate', () => revokeVaultGrant(ws.win.id + ':' + tabId));

  // Forward navigation events to the owning window's UI renderer
  view.webContents.on('page-title-updated', (_e, title) => {
    sendWin('tabview:title-updated', { tabId, title });
  });

  view.webContents.on('did-navigate', (_e, url, status) => {
    if (liveAccount && wc.getBackgroundThrottling()===isDiscord(url)) {
      wc.setBackgroundThrottling(!isDiscord(url));
    }
    if (discordWorkspace) view.discordLoaded = status >= 200 && status < 300 && isDiscord(url);
    sendWin('tabview:navigated', {
      tabId, url,
      canGoBack: view.webContents.navigationHistory.canGoBack(),
      canGoForward: view.webContents.navigationHistory.canGoForward()
    });
  });

  view.webContents.on('did-navigate-in-page', (_e, url) => {
    sendWin('tabview:navigated', {
      tabId, url,
      canGoBack: view.webContents.navigationHistory.canGoBack(),
      canGoForward: view.webContents.navigationHistory.canGoForward()
    });
  });

  view.webContents.on('did-start-loading', () => {
    sendWin('tabview:load-change', { tabId, loading: true });
  });

  view.webContents.on('did-stop-loading', () => {
    sendWin('tabview:load-change', {
      tabId,
      loading: false,
      url: view.webContents.getURL(),
      title: view.webContents.getTitle(),
      canGoBack: view.webContents.navigationHistory.canGoBack(),
      canGoForward: view.webContents.navigationHistory.canGoForward()
    });
  });

  view.webContents.on('did-fail-load', (_e, errorCode, errorDescription, validatedURL, isMainFrame) => {
    if (errorCode === -3) return; // aborted (user navigated away)

    if (!isMainFrame) return;
    sendWin('tabview:fail-load', { tabId, errorCode, errorDescription, url: validatedURL });
  });

  view.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) {
      sendWin('browser:new-tab-request', url);
    }
    return { action: 'deny' };
  });

  view.webContents.on('found-in-page', (_e, result) => {
    sendWin('tabview:find-result', {
      tabId,
      activeMatchOrdinal: result.activeMatchOrdinal,
      matches: result.matches
    });
  });

  // Right-click context menu for web page content
  view.webContents.on('context-menu', (_e, params) => {
    const { selectionText, isEditable, linkURL, srcURL, mediaType, editFlags, pageURL } = params;
    const items = [];

    // Link
    if (linkURL) {
      items.push(
        { label: 'Open Link in New Tab', click: () => sendWin('browser:new-tab-request', linkURL) },
        { label: 'Copy Link Address',    click: () => clipboard.writeText(linkURL) },
        { type: 'separator' }
      );
    }

    // Image
    if (mediaType === 'image' && srcURL) {
      items.push(
        { label: 'Copy Image Address', click: () => clipboard.writeText(srcURL) },
        { type: 'separator' }
      );
    }

    // Editable field
    if (isEditable) {
      if (editFlags.canCut)   items.push({ label: 'Cut',        role: 'cut',       accelerator: 'CmdOrCtrl+X' });
      if (editFlags.canCopy || selectionText) items.push({ label: 'Copy', role: 'copy', accelerator: 'CmdOrCtrl+C' });
      if (editFlags.canPaste) items.push({ label: 'Paste',      role: 'paste',     accelerator: 'CmdOrCtrl+V' });
      if (editFlags.canSelectAll) items.push({ label: 'Select All', role: 'selectAll', accelerator: 'CmdOrCtrl+A' });
      items.push({ type: 'separator' });
    } else if (selectionText) {
      items.push(
        { label: 'Copy', role: 'copy', accelerator: 'CmdOrCtrl+C' },
        { label: 'Copy as Plain Text', click: () => clipboard.writeText(selectionText) },
        { type: 'separator' }
      );
    }

    // Navigation
    items.push(
      { label: 'Back',    enabled: view.webContents.navigationHistory.canGoBack(),    click: () => view.webContents.navigationHistory.goBack() },
      { label: 'Forward', enabled: view.webContents.navigationHistory.canGoForward(), click: () => view.webContents.navigationHistory.goForward() },
      { label: 'Reload',  click: () => view.webContents.reload() },
      { type: 'separator' },
      { label: 'Copy Page URL', click: () => clipboard.writeText(pageURL || view.webContents.getURL()) }
    );

    Menu.buildFromTemplate(items).popup({ window: ws.win });
  });

  // Navigation, find and context menu callbacks close over these bindings.
  // The window-open handler above also follows them when the page moves.
  view.setOwner = (owner,id) => { ws=owner; tabId=id; };
  view.__ramPartition = resolvedPartition; // for container-move detection in tabview:navigate
  ws.tabViews.set(tabId, view);
  return view;
}

// Detach + destroy a tab view owned by a window, revoking its vault grants
function destroyTabView(ws, tabId) {
  const view = ws.tabViews.get(tabId);
  if (!view) return;
  try {
    if (!ws.win.isDestroyed() && ws.win.contentView?.children?.includes(view)) {
      ws.win.contentView.removeChildView(view);
    }
  } catch {}
  forgetAlertTab(view.webContents);
  view.webContents.removeAllListeners();
  try { view.webContents.close(); } catch {}
  ws.tabViews.delete(tabId);
  revokeVaultGrant(`${ws.win.id}:${tabId}`);
}

// Normal windows share one profile's partitions. Isolated profile windows
// have their own temporary stores and must never exchange pages.
function assignExtraNumber(ws) {
  if (ws.part!==null || ws.win===mainWindow || ws.extraNumber) return;
  const used=new Set([...windows.values()].map(w=>w.extraNumber));
  let number=(workspaceParts?.length || 1)+1;
  while (used.has(number)) number++;
  ws.extraNumber=number;
}

handle('tabs:move-window',e=>{
  const ws=winStateFor(e.sender);
  return {incoming:!!ws.incoming,detached:!!ws.extraNumber,locked:isScreenLocked && !ws.profile};
});
listen('tabs:ready',e=>{
  const ws=winStateFor(e.sender);
  ws.moveReady=true;
  ws.incoming?.resolve(true);
  if (ws.restoring) {
    ws.restoring=false;
    ws.win.show();
  }
});

handle('tabs:move',async(e,{tab,action,point})=>{
  const source=winStateFor(e.sender);
  const epoch=sessionEpoch, owner=activeProfileUuid;
  const usable=ws=>ws && !ws.profile && ws.moveReady && !ws.win.isDestroyed() &&
    !ws.win.webContents.isDestroyed() && !ws.win.webContents.isCrashed() &&
    ws.win.webContents.getURL()===shellURL && ws.partitions===PARTITIONS;
  const allowed=()=>!isScreenLocked && !desktop.locked() && profileSessionReady() &&
    epoch===sessionEpoch && activeProfileUuid===owner && usable(source);
  if (!allowed() || source.moving || !['new','back','drop'].includes(action) ||
      typeof tab?.id!=='string' || typeof tab.url!=='string' || typeof tab.title!=='string' ||
      !source.partitions.has(tab.container)) return false;
  const view=source.tabViews.get(tab.id);
  if (view ? view.__ramPartition!==source.partitions.get(tab.container) :
      (tab.url && !tab.deferred && !tab.failed)) return false;
  let target,created;
  if (action==='back') {
    target=windows.get(source.returnTo);
    if (!target) return false;
  } else if (action==='drop') {
    if (![point?.x,point?.y].every(n=>Number.isInteger(n) && Math.abs(n)<100000)) return false;
    target=tabTransfer.dropDestination([...windows.values()].sort((a,b)=>(b.focusTime||0)-(a.focusTime||0)),source,point);
  }
  source.moving=true;
  let timer;
  try {
    if (!target) {
      let resolve;
      const ready=new Promise(done=>{resolve=done;});
      created=await createBrowserWindow(null,null,{from:source.win.id,resolve});
      target=windows.get(created.id);
      tabTransfer.positionWindow(require('electron').screen,created,source.win,action==='drop'?point:null);
      timer=setTimeout(()=>resolve(false),10000);
      if (!await ready) return false;
    }
    if (!allowed() || !usable(target) || target===source || target.moving ||
        source.tabViews.get(tab.id)!==view || view?.webContents.isDestroyed()) return false;
    const incoming=tabTransfer.transfer(source,target,tab,view,vaultGrantedOrigins);
    created=null; // target now owns the live page
    target.incoming=null;
    assignExtraNumber(target);
    // Preserve the moved entry even if quit arrives before either renderer
    // posts its next snapshot. The new window owns this entry immediately.
    const old=source.saved;
    const entry=old?.tabs.find(t=>t.tabId===tab.id);
    if (entry) {
      old.tabs=old.tabs.filter(t=>t!==entry);
      target.saved ||= {tabs:[],activeIndex:0};
      target.saved.activeIndex=target.saved.tabs.length;
      target.saved.tabs.push({...entry,tabId:incoming.id,url:incoming.url});
      if (workspaceParts && target.part!==null) workspaceParts[target.part]=target.saved;
      saveWorkspace();
    }
    if (target.win.isMinimized()) target.win.restore();
    target.win.show();
    target.win.focus();
    inboxChanged();
    return true;
  } finally {
    clearTimeout(timer);
    source.moving=false;
    if (created && !created.isDestroyed()) created.destroy();
  }
});

handle('tabview:navigate', (e, { tabId, url, partition }) => {
  const ws = winStateFor(e.sender);
  if (!ws) return;
  if (quitting || resetting || profileSwitchInProgress || panicPromise || (!ws.profile && (isScreenLocked || (activeProfileHasPin && !activeProfileKey)))) return;
  if (typeof url !== 'string' || !/^https?:\/\//i.test(url) || !URL.canParse(url)) return;
  // Moving a tab between containers (spec 6.5): a WebContentsView's session
  // partition is fixed at creation, so recreate the view in the new one.
  const existing = ws.tabViews.get(tabId);
  if (existing && partition && existing.__ramPartition !== resolvePartitionFor(ws, partition)) {
    destroyTabView(ws, tabId);
  }
  const view = getOrCreateTabView(ws, tabId, partition, url);
  view.webContents.loadURL(url).catch(() => {});
});

handle('tabview:show', (e, { tabId, bounds }) => {
  const ws = winStateFor(e.sender);
  if (!ws || ws.win.isDestroyed()) return;
  const view = ws.tabViews.get(tabId);
  if (!view) return;
  if (!ws.profile && isScreenLocked) return;
  const b = {
    x: Math.round(bounds.x),
    y: Math.round(bounds.y),
    width: Math.round(bounds.width),
    height: Math.round(bounds.height)
  };
  if (!ws.win.contentView.children.includes(view)) {
    ws.win.contentView.addChildView(view);
  }
  view.setBounds(b);
});

handle('tabview:hide', (e, tabId) => {
  const ws = winStateFor(e.sender);
  if (!ws || ws.win.isDestroyed()) return;
  const view = ws.tabViews.get(tabId);
  if (view && ws.win.contentView.children.includes(view)) {
    ws.win.contentView.removeChildView(view);
  }
});

handle('tabview:close', (e, tabId) => {
  const ws = winStateFor(e.sender);
  if (!ws) return;
  destroyTabView(ws, tabId);
});

handle('tabview:go-back', (e, tabId) => {
  winStateFor(e.sender)?.tabViews.get(tabId)?.webContents.navigationHistory.goBack();
});

handle('tabview:go-forward', (e, tabId) => {
  winStateFor(e.sender)?.tabViews.get(tabId)?.webContents.navigationHistory.goForward();
});

handle('tabview:reload', (e, tabId) => {
  winStateFor(e.sender)?.tabViews.get(tabId)?.webContents.reload();
});

listen('tabview:zoom-in',    (e, tabId) => { const v = winStateFor(e.sender)?.tabViews.get(tabId); if (v) v.webContents.setZoomLevel(v.webContents.getZoomLevel() + 0.5); });
listen('tabview:zoom-out',   (e, tabId) => { const v = winStateFor(e.sender)?.tabViews.get(tabId); if (v) v.webContents.setZoomLevel(v.webContents.getZoomLevel() - 0.5); });
listen('tabview:zoom-reset', (e, tabId) => { winStateFor(e.sender)?.tabViews.get(tabId)?.webContents.setZoomLevel(0); });

listen('tabview:find', (e, { tabId, text, forward }) => {
  const v = winStateFor(e.sender)?.tabViews.get(tabId);
  if (!v) return;
  if (!text) { v.webContents.stopFindInPage('clearSelection'); return; }
  v.webContents.findInPage(text, { forward: forward !== false, findNext: true });
});

listen('tabview:find-stop', (e, tabId) => {
  winStateFor(e.sender)?.tabViews.get(tabId)?.webContents.stopFindInPage('clearSelection');
});

// ─────────────────────────────────────────────────────────────────────────────
// App lifecycle
// ─────────────────────────────────────────────────────────────────────────────

app.on('web-contents-created', (_event, contents) => {
  if (contents.getType() === 'webview') {
    hardenGuestWebContents(contents);
  }
});


// ── Custom minimal menu bar ───────────────────────────────────────────────────
// A tab that has been pulled out is still an open account. Reopening
// missing slots must not create a second Discord page for that account.
function discordSlotsIn(ws) {
  const slots=new Set();
  for (const view of ws.tabViews.values()) {
    if (view.webContents.isDestroyed() || !isDiscord(view.webContents.getURL())) continue;
    const slot=discord.slots.find(s=>ws.partitions.get(s.id)===view.__ramPartition);
    if (slot) slots.add(slot.id);
  }
  for (const tab of ws.saved?.tabs || []) if (isDiscord(tab.url)) slots.add(tab.container);
  return slots;
}

function discordSlotsElsewhere(destination) {
  const slots=new Set();
  for (const ws of windows.values()) {
    if (ws===destination || ws.profile || ws.win.isDestroyed()) continue;
    for (const id of discordSlotsIn(ws)) slots.add(id);
  }
  return [...slots];
}

// Resolve a named account against live windows before opening a missing tab.
// No saved names, cookies or page contents need to leave the workspace.
handle('discord:open-slot',(e,owner,id)=>{
  const source=winStateFor(e.sender);
  const slot=discord.slots.find(s=>s.id===id);
  if (!slot || !workspaceState(source) || activeProfileUuid!==owner) return false;
  const regular=[...windows.values()].filter(w=>!w.profile && !w.win.isDestroyed() && w.partitions===PARTITIONS);
  const part=workspaceParts?.length===4 ? discord.groups.indexOf(slot.group) : 0;
  const target=regular.find(w=>discordSlotsIn(w).has(id)) ||
    regular.find(w=>w.part===part) || regular.find(w=>w.win===mainWindow) || source;
  if (!target.moveReady || target.moving || target.win.webContents.isCrashed()) return false;
  if (target.win.isMinimized()) target.win.restore();
  target.win.show();
  target.win.focus();
  target.win.webContents.send('discord:show-slot',owner,id);
  return true;
});

function buildAppMenu(profiles = []) {
  // Menu actions target the focused window so New Tab / Reload / etc. work in
  // whichever window the user is using; fall back to the primary window.
  const send = (ch) => {
    const w = BrowserWindow.getFocusedWindow() || mainWindow;
    if (w && !w.isDestroyed()) w.webContents.send(ch);
  };
  // Only PIN-less, non-hidden profiles can open from the menu — a menu click
  // must never bypass PIN or unlock-phrase verification.
  const profileWindowItems = profiles
    .filter((p) => !p.hasPin && !p.hidden)
    .map((p) => ({
      label: p.name,
      click: () => { openProfileWindow(p.uuid).catch(() => {}); }
    }));
  const template = [
    {
      label: 'RAM Browser',
      submenu: [
        { label: 'About RAM Browser', role: 'about' },
        { type: 'separator' },
        { label: 'Settings', accelerator: 'CommandOrControl+,', click: () => send('menu:settings') },
        { type: 'separator' },
        { label: 'Quit RAM Browser', role: 'quit' }
      ]
    },
    {
      label: 'File',
      submenu: [
        { label: 'New Tab', accelerator: 'CommandOrControl+T', click: () => send('menu:new-tab') },
        { label: discordWorkspace ? 'Open 20 Discord Tabs' : 'Open Four Discord Tabs', click: () => {
          if (isScreenLocked || !profileSessionReady()) return;
          if (workspaceParts?.length!==4) {
            const ws=windows.get((BrowserWindow.getFocusedWindow() || mainWindow)?.id);
            if (!ws || ws.profile || !discordWorkspace) return send('menu:discord-tabs');
            const destination=windows.get(mainWindow?.id) || ws;
            destination.win.webContents.send('menu:discord-tabs',discordSlotsElsewhere(destination));
            return;
          }
          workspaceParts.forEach((part,i)=>{
            const existing=[...windows.values()].find(w=>w.part===i);
            const elsewhere=discordSlotsElsewhere(existing);
            if (existing) existing.win.webContents.send('menu:discord-tabs',elsewhere);
            else {
              if (!part.tabs.length) part.tabs=discord.initialTabs().slice(i*5,i*5+5).filter(t=>!elsewhere.includes(t.container));
              if (!part.tabs.length) return;
              createBrowserWindow(null,i);
            }
          });
        } },
        { label: 'New Window', accelerator: 'CommandOrControl+N', click: () => { createBrowserWindow(null).catch(() => {}); } },
        {
          label: 'New Profile Window',
          submenu: profileWindowItems.length
            ? profileWindowItems
            : [{ label: 'No PIN-less profiles', enabled: false }]
        },
        { type: 'separator' },
        { label: 'Close Tab', accelerator: 'CommandOrControl+W', click: () => send('menu:close-tab') }
      ]
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' }, { role: 'redo' }, { type: 'separator' },
        { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }
      ]
    },
    {
      label: 'View',
      submenu: [
        { label: 'Reload',   accelerator: 'CommandOrControl+R',   click: () => send('menu:reload') },
        { label: 'Back',     accelerator: 'CommandOrControl+[',   click: () => send('menu:back') },
        { label: 'Forward',  accelerator: 'CommandOrControl+]',   click: () => send('menu:forward') },
        { type: 'separator' },
        { label: 'Focus URL Bar',  accelerator: 'CommandOrControl+L', click: () => send('menu:focus-url') },
        { label: 'Find in Page',   accelerator: 'CommandOrControl+F', click: () => send('menu:find') },
        { type: 'separator' },
        { label: 'Zoom In',    accelerator: 'CommandOrControl+=', click: () => send('menu:zoom-in') },
        { label: 'Zoom Out',   accelerator: 'CommandOrControl+-', click: () => send('menu:zoom-out') },
        { label: 'Actual Size', accelerator: 'CommandOrControl+0', click: () => send('menu:zoom-reset') },
        { type: 'separator' },
        { label: 'Next Tab',     accelerator: 'Control+Tab',       click: () => send('menu:next-tab') },
        { label: 'Previous Tab', accelerator: 'Control+Shift+Tab', click: () => send('menu:prev-tab') },
        { type: 'separator' },
        { label: 'Toggle Full Screen', role: 'togglefullscreen' }
      ]
    },
    {
      label: 'Privacy',
      submenu: [
        { label: 'Panic — Clear Browsing Session', accelerator: 'CommandOrControl+Shift+X', click: () => send('menu:panic') },
        { label: 'Lock Now', accelerator: 'CommandOrControl+Shift+L', click: () => activeProfileHasPin ? lockGlobal('manual') : send('menu:lock') },
        ...discordWorkspace ? [{ label:'Test Telegram and Lock…', id:'test-telegram-lock',
          click:(_item,win)=>testTelegramAndLock(win || mainWindow) }] : [],
        { label: 'Privacy Controls', accelerator: 'CommandOrControl+Shift+P', click: () => send('menu:privacy') },
        { label: 'Screenshot Tool', accelerator: 'CommandOrControl+Shift+S', click: () => send('menu:screenshot') }
      ]
    },
    {
      label: 'Window',
      submenu: [
        { role: 'minimize' },
        { role: 'zoom' },
        { type: 'separator' },
        { role: 'front' }
      ]
    }
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// Rebuild the menu with the current profile list (call after any profile
// create/update/delete so the New Profile Window submenu stays current)
async function refreshAppMenu() {
  try {
    buildAppMenu(await profileManager.listProfiles());
  } catch {
    buildAppMenu();
  }
}

app.whenReady().then(async () => {
  app.setName('RAM Browser');
  if (process.platform === 'darwin') app.setAboutPanelOptions({applicationName:'RAM Browser'});
  // Separate in-memory network context. It shares RAM's routing decisions
  // with browsing sessions but never their cookies, extensions or cache.
  telegramStore=session.fromPartition('ram-telegram',{cache:false});
  await telegramStore.setProxy(proxyConfig(proxyUrl));
  telegramStore.webRequest.onBeforeRequest((details,done)=>{
    const allowed=telegramAllowed() && details.method==='POST' &&
      /^https:\/\/api\.telegram\.org\/bot[0-9]+:[a-zA-Z0-9_-]+\/sendMessage$/.test(details.url);
    done({cancel:!allowed});
  });
  const {powerMonitor,powerSaveBlocker}=require('electron');
  if (process.platform==='darwin') power=createMonitor({
    blocker:powerSaveBlocker,monitor:powerMonitor,
    watch:(report,failed)=>watchPower(app.isPackaged,report,failed),
    screen:off=>powerMonitor.emit('ram-display-sleep',off),
    changed:state=>{
      if (!isScreenLocked && profileSessionReady()) sendGlobalProfileWindows('private-alert:power',state);
    },
    recover:recoverNotifications
  });
  desktop.watch(locked=>{
    if (locked) telegram.lock(alertPrefs.locked);
    sendGlobalProfileWindows('telegram:changed');
    updatePreviewMode();
    if (!locked) flushNotificationQueue();
    if (locked) sendGlobalProfileWindows('private-alert:event',{clear:true});
    inboxChanged();
    if (!locked && discordWorkspace) sendGlobalProfileWindows('discord:workspace-changed');
  });
  // 0a. Set custom minimal menu bar (rebuilt with profiles after init below)
  buildAppMenu();

  // Ram logo in the macOS Dock during dev runs (packaged builds get it from
  // build/icon.icns via electron-builder; build/ is not shipped in the asar)
  if (process.platform === 'darwin' && !app.isPackaged && app.dock) {
    try { app.dock.setIcon(path.join(__dirname, '../assets/ram.png')); } catch {}
  }

  // 2. Init profile manager (creates default profile if needed)
  const newProfile = await profileManager.init(app.getPath('userData'),discordWorkspace);
  for (const profile of await profileManager.listProfiles(true)) {
    if (profile.hasPin) await pinGuard.recover(profile.uuid);
  }

  // Rebuild the menu now that profiles exist (New Profile Window submenu)
  await refreshAppMenu();

  await ghost.initialize();
  await updates.init();
  // 3. Activate default profile
  const activeProfile = await profileManager.getActiveProfile();
  if (activeProfile) {
    isScreenLocked = !!activeProfile.hasPin;
    // Never create a replacement key when secure storage is unavailable.
    const key = isScreenLocked ? null : await profileManager.resolveKey(activeProfile);
    await activateProfile(activeProfile, key);
    if (newProfile && discordWorkspace) {
      await tabSnapshotManager.writeDirect(discord.initialTabs(),0);
    }
    if (!isScreenLocked && !proxyUrl && !routingError) await ghost.resume();
  }

  // 4. Create window
  createMainWindow();
  // Optional, one-shot readiness check for a fresh desktop launch. No
  // debugging port, page scripts, URLs, profile IDs or account information.
  if (discordWorkspace && process.argv.includes('--discord-startup-summary')) {
    let checks = 0;
    const timer = setInterval(()=>{
      const shells = [...windows.values()].filter(w=>w.part!==null);
      if (!shells.length || ++checks > 100) { clearInterval(timer); return; }
      const loaded = new Set();
      for (const ws of shells) for (const view of ws.tabViews.values()) {
        const wc = view.webContents;
        if (view.discordLoaded && !wc.isDestroyed() && !wc.isLoadingMainFrame() && isDiscord(wc.getURL()) &&
            alertTabs.has(wc) && wc.session.isPersistent()) loaded.add(wc.session);
      }
      console.info('RAM Browser startup · '+shells.length+' windows · persistent Discord sessions ready · '+loaded.size);
      if (loaded.size===discord.slots.length) clearInterval(timer);
    },2000);
  }

  // Register global keyboard shortcut for panic (Cmd+Shift+X on macOS, Ctrl+Shift+X on Win/Linux).
  // Single panic path: performPanic() wipes in main (works even if the
  // renderer is hung), then the renderer is told to reset its UI. The menu
  // item's accelerator shows the same keys; when the app is focused this
  // global shortcut intercepts them — both converge on performPanic().
  globalShortcut.register('CommandOrControl+Shift+X', async () => {
    // performPanic broadcasts 'privacy:panic-triggered' to all windows —
    // no per-window send needed here.
    try { await performPanic(); } catch {}
  });

  // 5. Start wipe countdown ticker — attach listeners BEFORE startTick() to avoid missing first event
  wipeEngine.on('tick', (countdowns) => {
    const uuid = activeProfileUuid;
    const seconds = (uuid && countdowns[uuid]) ?? null;
    broadcast('wipe:countdown', {
      seconds,
      formatted: seconds != null ? formatCountdown(seconds) : '--:--:--'
    });
  });

  wipeEngine.clearManaged = async () => {
    await Promise.all([clearManagedStorage(),clearActiveSnapshot()]);
  };
  wipeEngine.startTick();

  wipeEngine.on('before-wipe', () => {
    resetting = true;
    setVaultMode('locked');
  });
  wipeEngine.on('wiped', () => {
    resetting = false;
    notificationQueue.length = 0;
    if (reportResetOnWipe) resetPrivacyReport();
    broadcast('wipe:done');
    if (discordWorkspace) sendGlobalProfileWindows('discord:workspace-changed');
  });
  wipeEngine.on('wipe-failed', () => {
    resetting = false;
    broadcast('wipe:failed');
  });

  app.on('activate', () => {
    if (!windows.size) createMainWindow();
  });
}).catch((err) => {
  console.error('[startup]', err.code || 'Initialization failed');
  if (process.env.NODE_ENV !== 'test') dialog.showErrorBox('RAM could not start',
    err.code === 'KEYCHAIN_UNAVAILABLE' ? err.message :
      'Check profile storage and disk access, then restart RAM. Existing profiles have not been reset.');
  app.exit(1);
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

// Complete normal shutdown only after Chromium has flushed site data. Do not
// copy cookies, extend their expiration or serialize them into tab snapshots.
let readyToQuit = false;
app.on('before-quit', async e => {
  if (readyToQuit) return;
  e.preventDefault();
  if (quitting) return;
  quitting = true;
  resetAlerts();
  const wipe = rememberSignIns ? savedWipeOnQuit : wipeOnQuit;
  try {
    if (activeProfileUuid) wipeEngine.cancel(activeProfileUuid);
    await pinGuard.flush();
    await profileManager.flush();
    await panicPromise;
    for (const uuid of pendingQuitWipes) {
      await Promise.all([clearSavedWindows(uuid),clearSnapshotFiles(profileManager.profileDir(uuid)),
        ...[...partitionsFor(uuid, true).values()].map(clearPartition)]);
      pendingQuitWipes.delete(uuid);
    }
    if (wipe && activeProfileUuid) {
      await wipeEngine.wipeNow(activeProfileUuid, [...PARTITIONS.values()]);
    } else {
      await Promise.all([ghost.stop(), tabSnapshotManager?.flush(),
        ...(rememberSignIns ? [...PARTITIONS.values()].map(flushPartition) : [])]);
    }
    readyToQuit = true;
    app.quit();
  } catch {
    quitting = false;
    if (activeProfileUuid) scheduleCleanup();
    dialog.showErrorBox('RAM could not finish quitting', 'Check available disk space and try again. Session cleanup or saving may be incomplete.');
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// IPC handlers
// ─────────────────────────────────────────────────────────────────────────────

// Vault
const VAULT_TIMED_MS = 5 * 60 * 1000; // 5-minute timed grant

function setVaultMode(mode, durationMs = VAULT_TIMED_MS) {
  if (!['locked', 'session', 'timed'].includes(mode)) throw new Error(`Bad vault mode: ${mode}`);
  // Clear any existing timed timer
  if (vaultTimedTimer) { clearTimeout(vaultTimedTimer); vaultTimedTimer = null; }
  vaultMode = mode;
  vaultTimedExpiry = null;
  // Revoke all per-origin session grants when vault is locked
  if (mode === 'locked') stopGrantedMedia();

  if (mode === 'timed') {
    vaultTimedExpiry = Date.now() + durationMs;
    vaultTimedTimer = setTimeout(() => {
      stopGrantedMedia();
      vaultMode = 'locked';
      vaultTimedExpiry = null;
      vaultTimedTimer = null;
      broadcast('vault:mode-changed', { mode: 'locked', timedExpired: true });
    }, durationMs);
    if (vaultTimedTimer.unref) vaultTimedTimer.unref();
  }

  broadcast('vault:mode-changed', {
    mode: vaultMode,
    expiresAt: vaultTimedExpiry
  });
  return { mode: vaultMode, expiresAt: vaultTimedExpiry };
}

handle('vault:set-mode', (_e, mode, durationMs) => setVaultMode(mode, durationMs));
handle('vault:get-mode', () => ({
  mode: vaultMode,
  expiresAt: vaultTimedExpiry,
  secondsLeft: vaultTimedExpiry ? Math.max(0, Math.ceil((vaultTimedExpiry - Date.now()) / 1000)) : null
}));

// Network
handle('network:get-status', () => networkStatus());
handle('vpn:get-proxy', () => ({ url:proxyUrl }));
handle('vpn:set-proxy', (_e,url) => changeRoute(url));
handle('vpn:disconnect', () => changeRoute(''));
let previousProxy = '';
handle('tor:enable', async () => {
  if (ghost.phase !== 'idle') return {ok:false,error:'Disconnect CyberGhost first.'};
  if (!/^socks5:\/\/127\.0\.0\.1:9[01]50$/.test(proxyUrl)) previousProxy = proxyUrl;
  for (const port of [9150,9050]) {
    const online = await new Promise(resolve => {
      const socket = require('node:net').connect(port,'127.0.0.1');
      function finish(ok) { socket.destroy(); resolve(ok); }
      socket.setTimeout(1500, () => finish(false));
      socket.on('error', () => finish(false));
      socket.on('connect', () => socket.write(Buffer.from([5,1,0])));
      socket.on('data', b => finish(b[0] === 5 && b[1] === 0));
    });
    if (online) return changeRoute('socks5://127.0.0.1:' + port);
  }
  routingError = true;
  broadcast('network:status',networkStatus());
  return {ok:false};
});
handle('tor:disable', () => changeRoute(previousProxy));

handle('updates:status', async () => ({...updates.status(),local:updates.status().available ? null : await localUpdateStatus(app)}));
handle('updates:set', (event, value) => {
  if (isScreenLocked || winStateFor(event.sender).profile || activeProfileIsDecoy) return updates.status();
  return updates.set(value);
});

handle('cyberghost:status', () => ghost.status());
handle('cyberghost:connect', (e,country) => {
  if (isScreenLocked || activeProfileIsDecoy || resetting || quitting || panicPromise ||
      profileSwitchInProgress || winStateFor(e.sender).profile) return {error:'Unavailable in this profile.'};
  if (proxyUrl || changingRoute || routingError) return {error:'Disconnect the custom proxy or Tor first.'};
  return ghost.connect(country);
});
handle('cyberghost:disconnect', e => {
  if (isScreenLocked || winStateFor(e.sender).profile) return {error:'Unlock the primary profile first.'};
  return ghost.stop(true);
});
handle('cyberghost:reconnect', (e, enabled) => {
  if (isScreenLocked || activeProfileIsDecoy || winStateFor(e.sender).profile || quitting ||
      resetting || profileSwitchInProgress || typeof enabled !== 'boolean') throw Error('Unavailable in this profile.');
  return ghost.setReconnect(enabled);
});

function canMigrate(e,epoch) {
  return !e.sender.isDestroyed() && winStateFor(e.sender)?.win===mainWindow &&
    !isScreenLocked && profileSessionReady() && epoch===sessionEpoch;
}
let readingOrion = false;
handle('orion:preview',async (e,text)=>{
  const epoch = sessionEpoch;
  if (!canMigrate(e,epoch)) return {error:'Unlock the main RAM window first.'};
  if (typeof text==='string' && text.length<=1024*1024) {
    return orion.preview(text.split(/\r?\n/).map(line=>line.trim()).filter(Boolean));
  }
  if (text!==undefined || readingOrion) return {error:'Finish the current preview or paste a shorter list.'};
  readingOrion = true;
  try {
    const result = await orion.readWindow(app.isPackaged);
    return canMigrate(e,epoch) ? result : {error:'Preview expired.'};
  } finally { readingOrion = false; }
});
handle('orion:manage',(e,request)=>{
  const epoch = sessionEpoch;
  const valid = () => canMigrate(e,epoch) && request?.owner===activeProfileUuid;
  return pinGuard.queue(async()=>{
    if (!valid() || !CONTAINERS.includes(request.container)) return {error:'Unlock the main RAM window and try again.'};
    try {
      if (request.action==='add' && request.create) {
        const name = typeof request.create==='string' && request.create.trim();
        if (!name || name.length>40 || (await profileManager.listProfiles()).some(p=>p.name===name)) {
          return {error:'Choose a unique profile name of up to 40 characters.'};
        }
        if (!valid()) return {error:'Profile changed. Start again.'};
        await profileManager.createProfile({name},(dir,key)=>{
          if (!valid()) throw Error('Profile changed');
          orion.manage(dir,key,request);
        });
        refreshAppMenu().catch(()=>{});
        return valid() ? {created:name} : {error:'Profile changed.'};
      }
      if (!rememberSignIns) return {error:'Use a new saved profile or select a persistent profile.'};
      return orion.manage(profileManager.profileDir(activeProfileUuid),activeProfileKey,request);
    } catch { return {error:'Could not access this window list. Check the selection and available storage.'}; }
  });
});

handle('cookies:import', async (e,container) => {
  const ws = winStateFor(e.sender);
  const epoch = sessionEpoch;
  const valid = () => !ws.win.isDestroyed() && !isScreenLocked && !profileSwitchInProgress &&
    !panicPromise && !resetting && !activeProfileIsDecoy && sessionEpoch === epoch;
  if (!ws.partitions.has(container) || !valid()) return {error:'Import unavailable.'};
  const name = (ws.profile?.name || activeProfileName) + ' / ' + container;
  const target = session.fromPartition(ws.partitions.get(container));
  return importCookies(dialog,ws.win,name,target.cookies,valid,target.isPersistent());
});

handle('vpn:test', () => {
  if (!networkStatus().configured || networkStatus().blocked) return { ok:false, error:'No usable proxy configured' };
  return new Promise((resolve) => {
    const start = Date.now();
    let settled = false;
    const done = (result) => { if (!settled) { settled = true; resolve(result); } };
    const timer = setTimeout(() => done({ ok: false, error: 'Timed out', latencyMs: Date.now() - start }), 8000);
    const req = net.request({ session:session.fromPartition(PARTITIONS.get('default')), method:'GET', url:probe });
    req.on('response', (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        clearTimeout(timer);
        const latencyMs = Date.now() - start;
        const text = Buffer.concat(chunks).toString();
        const get = (key) => text.match(new RegExp(`${key}=([^\\n]+)`))?.[1]?.trim() || null;
        done({ ok: res.statusCode < 400, latencyMs, ip: get('ip'), loc: get('loc'), colo: get('colo') });
      });
    });
    req.on('error', (err) => { clearTimeout(timer); done({ ok: false, error: err.message, latencyMs: Date.now() - start }); });
    req.end();
  });
});

// Privacy / panic
handle('privacy:clear-all-data', async () => {
  if (process.env.NODE_ENV !== 'test') clipboard.clear();
  await clearManagedStorage();
  await clearActiveSnapshot();
  broadcast('session:reset');
  return { ok: true };
});

// Shared panic implementation — the ONLY wipe-everything path
// (global shortcut, menu, and privacy:panic IPC all converge here).
// In-flight guard: concurrent triggers (e.g. shortcut + IPC from the
// renderer's broadcast handler) coalesce into a single wipe.
let panicPromise = null;
function performPanic() {
  if (panicPromise) return panicPromise;
  lockEpoch++;
  panicPromise = (async () => {
    if (process.env.NODE_ENV !== 'test') clipboard.clear();
    setVaultMode('locked');   // force vault to locked on panic
    // A wipe must never unlock a locked profile.
    notificationQueue.length = 0; // drop queued notifications
    let incomplete=false;
    try {
      await Promise.all([clearManagedStorage(), clearActiveSnapshot()]);
    } catch(error) {
      incomplete=true;
      throw error;
    } finally {
      resetPrivacyReport();
      closeProfileWindows();
      sendGlobalProfileWindows('privacy:panic-triggered');
      if (incomplete) sendGlobalProfileWindows('wipe:failed');
    }
  })().finally(() => {
    panicPromise = null;
    if (discordWorkspace) sendGlobalProfileWindows('discord:workspace-changed');
  });
  return panicPromise;
}

handle('privacy:panic', async () => {
  await performPanic();
  return { ok: true };
});

// Wipe
handle('wipe:get-countdown', () => {
  const seconds = activeProfileUuid ? wipeEngine.secondsRemaining(activeProfileUuid) : null;
  return { seconds, formatted: seconds != null ? formatCountdown(seconds) : '--:--:--' };
});

handle('wipe:trigger-now', async () => {
  if (!activeProfileUuid) return { ok: false };
  const partitions = [...PARTITIONS.values()];
  try { await wipeEngine.wipeNow(activeProfileUuid, partitions); } finally { scheduleCleanup(); }
  return { ok: true };
});

// Per-container wipe — wipes the SENDER window's container partition
// (an isolated profile window wipes its own namespaced session)
handle('wipe:container', async (e, { container }) => {
  if (!sessionNames.includes(container)) return { ok: false, reason: 'unknown_container' };
  const ws = winStateFor(e.sender);
  const partition = ws.partitions.get(container);
  sessionEpoch++;
  try {
    const targetProfile = ws.profile ? null : activeProfileUuid;
    for (const state of windows.values()) {
      for (const [id,view] of state.tabViews) {
        if (view.__ramPartition === partition) destroyTabView(state,id);
      }
      if (state.partitions.get(container) === partition) state.win.webContents.send('session:container-cleared',container);
    }
    alerts.clear();
    telegram.stop();
    clearInbox();
    if (workspaceParts && !ws.profile) for (const part of workspaceParts) {
      part.tabs=part.tabs.filter(tab=>tab.container!==container);
    }
    sendGlobalProfileWindows('private-alert:event',{clear:true});
    for (const state of windows.values()) if (state.saved && state.partitions.get(container)===partition)
      state.saved.tabs=state.saved.tabs.filter(tab=>tab.container!==container);
    await Promise.all([clearPartition(partition),clearSavedWindows(CONTAINERS.includes(container) ? targetProfile : null,container)]);
    // destroyTabView revoked the selected container's grants.
    return { ok: true, container };
  } catch (err) {
    return { ok: false, reason: err.message };
  }
});

let wipeIntervalMs = 24 * HOUR;

function storagePolicy(ws) {
  return {
    remember: !ws.profile && rememberSignIns,
    isolated: !!ws.profile,
    writable: !ws.profile && !isScreenLocked && !activeProfileIsDecoy,
    hours: wipeIntervalMs / HOUR,
    wipeOnQuit: rememberSignIns ? savedWipeOnQuit : wipeOnQuit
  };
}
function notifyStoragePolicy() {
  for (const ws of windows.values()) {
    if (!ws.win.isDestroyed()) ws.win.webContents.send('storage:changed', storagePolicy(ws));
  }
}
function canChangeStorage(ws) {
  return storagePolicy(ws).writable && !resetting && !quitting && !panicPromise &&
    !profileSwitchInProgress && !changingRoute && !['connecting','disconnecting'].includes(ghost.phase) && !!activeProfileUuid;
}
handle('discord:slots', () => discordWorkspace ? discord.slots : []);
handle('storage:get', e => storagePolicy(winStateFor(e.sender)));
handle('storage:remember', async (e, enabled) => {
  const ws = winStateFor(e.sender);
  if (ws.win.isDestroyed() || !canChangeStorage(ws) || typeof enabled !== 'boolean') return {ok:false};
  if (enabled === rememberSignIns) return {ok:true};
  const epoch = sessionEpoch;
  const uuid = activeProfileUuid;
  const {response} = await dialog.showMessageBox(ws.win, {
    type: 'warning', defaultId:0, cancelId:0,
    buttons: ['Cancel', enabled ? 'Remember sign-ins' : 'Clear and switch to private'],
    message: enabled ? 'Remember sign-ins for this profile?' : 'Remove saved sign-ins for this profile?',
    detail: 'This closes regular tabs in all windows of this profile and clears their current site data and saved tabs. Save your work first. ' +
      (enabled ? 'Sign in once in the new session. RAM will keep site data on this device. Automatic wipes and Wipe on Quit start off in this mode.'
        : 'RAM will delete saved site data and return to in-memory browsing. Your private wipe settings will apply again.')
  });
  if (response !== 1 || ws.win.isDestroyed() || epoch !== sessionEpoch || uuid !== activeProfileUuid ||
      !canChangeStorage(ws) || enabled === rememberSignIns) return {ok:false,canceled:true};
  profileSwitchInProgress = true;
  try {
    const next = await preparePartitions(uuid, enabled);
    if (epoch !== sessionEpoch || isScreenLocked || panicPromise || resetting || quitting) return {ok:false};
    wipeEngine.cancel(uuid);
    sessionEpoch++;
    resetAlerts();
    setVaultMode('locked');
    for (const state of windows.values()) {
      if (!state.profile) for (const id of state.tabViews.keys()) destroyTabView(state,id);
    }
    await Promise.all([clearActiveSnapshot(), ...[...PARTITIONS.values()].map(clearPartition)]);
    orion.clear(profileManager.profileDir(uuid));
    const updates = {rememberSignIns:enabled, savedWipeMs:0, savedWipeOnQuit:false};
    const prefs = activeProfileKey ? await profileManager.readPrefs(uuid,activeProfileKey) : {};
    await profileManager.updateProfile(uuid, updates);
    usePartitions(next,policyFor(updates,prefs));
    sendGlobalProfileWindows('session:reset');
    notifyStoragePolicy();
    return {ok:true};
  } catch {
    scheduleCleanup();
    return {ok:false,error:'Could not switch storage. Check your disk and try again.'};
  } finally { profileSwitchInProgress = false; }
});
handle('storage:wipe-on-quit', async (e, enabled) => {
  if (!canChangeStorage(winStateFor(e.sender)) || !rememberSignIns || typeof enabled !== 'boolean') return {ok:false};
  const uuid = activeProfileUuid;
  await profileManager.updateProfile(uuid,{savedWipeOnQuit:enabled});
  if (uuid === activeProfileUuid && rememberSignIns) savedWipeOnQuit = enabled;
  notifyStoragePolicy();
  return {ok:true};
});
handle('wipe:get-interval', () => ({ms:wipeIntervalMs, hours:wipeIntervalMs / HOUR}));
handleAuth('wipe:set-interval', async (e, {hours}) => {
  const ms = hours * HOUR;
  if (!canChangeStorage(winStateFor(e.sender)) ||
      (!validInterval(ms) && !(rememberSignIns && hours === 0))) return {ok:false};
  const uuid = activeProfileUuid;
  const epoch = sessionEpoch;
  if (rememberSignIns) {
    await profileManager.updateProfile(uuid, {savedWipeMs:ms});
  } else if (activeProfileKey) {
    const key = activeProfileKey;
    const prefs = await profileManager.readPrefs(uuid,key);
    if (!Object.keys(prefs).length) return {ok:false,error:'Could not read the profile. Wipe interval unchanged.'};
    await profileManager.writePrefs(uuid,{...prefs,wipeIntervalMs:ms},key);
  }
  if (uuid !== activeProfileUuid || epoch !== sessionEpoch) return {ok:false};
  wipeIntervalMs = ms;
  scheduleCleanup();
  notifyStoragePolicy();
  return {ok:true,hours};
});

listen('app:notify', (e, { title, body }) => {
  if (!winStateFor(e.sender).profile) sendNotification(title, body);
});

// Profiles
handle('profiles:list', async () => {
  const profiles = await profileManager.listProfiles();
  return profiles.map(({ uuid, name, color, hidden, hasPin, hasDecoy, pinLength, createdAt }) => ({
    uuid, name, color, hidden, hasPin, hasDecoy, pinLength, createdAt
  }));
});

handle('profiles:create', async (_e, opts) => {
  if (opts.pin && !/^\d{4,6}$/.test(opts.pin)) throw Error('Invalid PIN');
  const {name,color,hidden,pin} = opts;
  const profile = await profileManager.createProfile({name,color,hidden,pin});
  refreshAppMenu().catch(() => {});
  return { uuid: profile.uuid, name: profile.name, color: profile.color };
});

handleAuth('profiles:switch', (e, args) => {
  if (winStateFor(e.sender).profile || isScreenLocked) return { result:'busy' };
  return switchActive(args);
});
async function switchActive({ uuid, pin }, verified) {
  if (quitting || profileSwitchInProgress || resetting || panicPromise) return { result: 'busy', error: 'Profile switch already in progress' };
  profileSwitchInProgress = true;
  try {
  if (!verified && pin && (await profileManager.getProfile(uuid))?.hasPin) {
    const checked = await checkPin(uuid, pin);
    if (!['valid', 'decoy'].includes(checked.result)) return checked;
    verified = checked.result;
  }
  const result = await profileManager.switchProfile(uuid, pin, verified);
  if (result.result === 'ok') {
    activeProfileIsDecoy = false;
    await activateProfile(result.profile, result.key);
  } else if (result.result === 'decoy') {
    // Ghost mode cascade: wipe real sessions
    activeProfileIsDecoy = true;
    try {
      setVaultMode('locked');
      // Duress: no real-profile data may remain visible in another window
      closeProfileWindows();
      await clearManagedStorage();
      await clearActiveSnapshot();
      if (process.env.NODE_ENV !== 'test') clipboard.clear();
      // Drop queued real-profile notifications — nothing may replay in or
      // after ghost mode (spec 6.14)
      notificationQueue.length = 0;
    } catch {}
    await activateProfile(result.profile, result.key);
    // Notify every global-profile window to activate ghost mode UI
    sendGlobalProfileWindows('profile:ghost-mode', { active: true });
  }
  return {
    result: result.result,
    profile: result.profile ? {
      uuid: result.profile.uuid,
      name: result.profile.name,
      color: result.profile.color,
      hasPin: Boolean(result.profile.hasPin),
      pinLength: result.profile.pinLength || null
    } : null
  };
  } finally {
    profileSwitchInProgress = false;
    notifyAlertPrefs();
  }
}

handle('profiles:active', async (e) => {
  // Isolated profile windows report their own fixed profile, not the global one
  const ws = winStateFor(e.sender);
  if (ws?.profile) return { ...ws.profile, isolated:true };
  const profile = await profileManager.getActiveProfile();
  if (!profile) return null;
  return {
    uuid: profile.uuid,
    name: profile.name,
    color: profile.color,
    hasPin: Boolean(profile.hasPin),
    pinLength: profile.pinLength || null
  };
});

handleAuth('profiles:update', async (e, { uuid, updates }) => {
  if ((winStateFor(e.sender).profile?.uuid || activeProfileUuid)!==uuid) return {ok:false};
  const allowed=Object.fromEntries(Object.entries(updates).filter(([key])=>['name','color'].includes(key)));
  if (typeof updates.dashboardWidgets?.wStatusStrip==='boolean')
    allowed.dashboardWidgets={wStatusStrip:updates.dashboardWidgets.wStatusStrip};
  await profileManager.updateProfile(uuid,allowed);
  refreshAppMenu().catch(() => {});
  return { ok: true };
});

// Resolve a profile's prefs key. PIN-derived keys can't be re-derived without
// the PIN, so for the active (unlocked) profile use the cached session key.
async function keyForProfile(profile) {
  if (profile.uuid === activeProfileUuid && activeProfileKey) return activeProfileKey;
  return profileManager.resolveKey(profile);
}

handle('profiles:get-prefs', async (e, { uuid }) => {
  if ((winStateFor(e.sender).profile?.uuid || activeProfileUuid)!==uuid) return null;
  const profile = await profileManager.getProfile(uuid);
  if (!profile) return null;
  const key = await keyForProfile(profile);
  if (!key) return null;
  const prefs=await profileManager.readPrefs(uuid,key);
  // The bot token is write-only from the renderer, including the general
  // preferences bridge used by the dashboard.
  delete prefs.telegram;
  if (profile.dashboardWidgets) prefs.dashboardWidgets=profile.dashboardWidgets;
  return prefs;
});

handleAuth('profiles:set-homepage', async (_e, { uuid, url }) => {
  const profile = await profileManager.getProfile(uuid);
  if (!profile) return { ok: false };
  const key = await keyForProfile(profile);
  if (!key) return { ok: false };
  const prefs = await profileManager.readPrefs(uuid, key);
  if (!Object.keys(prefs).length) return {ok:false};
  prefs.homepageUrl = url || null;
  await profileManager.writePrefs(uuid, prefs, key);
  return { ok: true };
});

handle('profiles:get-homepage', async (_e, { uuid }) => {
  const profile = await profileManager.getProfile(uuid);
  if (!profile) return { url: null };
  const key = await keyForProfile(profile);
  if (!key) return { url: null };
  const prefs = await profileManager.readPrefs(uuid, key);
  return { url: prefs.homepageUrl || null };
});

handle('profiles:set-unlock-phrase', async (_e, { uuid, phrase }) => {
  if (!await profileManager.getProfile(uuid)) throw Error('Unknown profile');
  await profileManager.setUnlockPhrase(uuid, phrase);
  return { ok: true };
});

handle('profiles:unlock-hidden', async (e, { phrase }) => {
  if (winStateFor(e.sender).profile || profileSwitchInProgress || resetting || panicPromise) return {found:false};
  profileSwitchInProgress = true;
  try {
  const result = await profileManager.unlockHiddenProfile(phrase);
  if (!result) return { found: false };
  if (result.needsPin) return {found:true, needsPin:true, uuid:result.profile.uuid, pinLength:result.profile.pinLength};
  activeProfileIsDecoy = false;
  await activateProfile(result.profile, result.key);
  return {
    found: true,
    profile: {
      uuid: result.profile.uuid,
      name: result.profile.name,
      color: result.profile.color
    }
  };
  } finally { profileSwitchInProgress = false; notifyAlertPrefs(); }
});

handle('profiles:delete', async (e, uuid) => {
  if (uuid === activeProfileUuid || !canChangeStorage(winStateFor(e.sender))) return {ok:false};
  const profile = await profileManager.getProfile(uuid);
  if (!profile) return {ok:false};
  if (profile.rememberSignIns) await Promise.all([...partitionsFor(uuid,true).values()].map(clearPartition));
  pendingQuitWipes.delete(uuid);
  await profileManager.deleteProfile(uuid);
  refreshAppMenu().catch(() => {});
  // Close any open isolated window for the deleted profile
  for (const ws of [...windows.values()]) {
    if (ws.profile?.uuid === uuid) { try { ws.win.close(); } catch {} }
  }
  return { ok: true };
});

// PIN
function handleAuth(channel, handler) {
  handle(channel, (event, args) => pinGuard.queue(async () => {
    if (quitting || (isScreenLocked && channel !== 'security:unlock')) return { ok:false, result:'busy', error:'Profile locked.' };
    return handler(event, args);
  }));
}

async function checkPin(uuid, pin, realOnly = false) {
  if (typeof pin !== 'string' || !/^\d{4,6}$/.test(pin)) return { result:'invalid-pin', error:'Enter a 4–6 digit PIN.' };
  return pinGuard.check(uuid, async () => {
    const verdict = await verifyPin(profileManager.profileDir(uuid), pin);
    return realOnly && verdict === 'decoy' ? 'invalid' : verdict;
  });
}

handle('security:pin-limit', () => pinGuard.limit());
handle('security:set-pin-limit', (e, n, migrate) => {
  if (winStateFor(e.sender).profile || (isScreenLocked && !migrate)) return pinGuard.limit();
  return pinGuard.setLimit(n, !!migrate);
});

handleAuth('pin:set', async (e, { uuid, pin, current }) => {
  if (uuid !== activeProfileUuid || winStateFor(e.sender).profile) return {ok:false,error:'Switch to this profile first.'};
  if (activeProfileHasPin) {
    const checked = await checkPin(uuid, current, true);
    if (checked.result !== 'valid') return {ok:false, ...checked};
  }
  // The overlay renders 4–6 dot slots — a PIN outside that range could never
  // be entered again, permanently locking the profile.
  if (!/^\d{4,6}$/.test(String(pin))) return { ok: false, error: 'PIN must be 4–6 digits' };
  const dir = profileManager.profileDir(uuid);
  const profile = await profileManager.getProfile(uuid);
  if (!profile) return { ok: false, error: 'Profile not found' };

  if (profile.hasDecoy && (String(pin).length !== profile.pinLength || await verifyPin(dir,pin) === 'decoy')) {
    return {ok:false,error:'Use a PIN of the same length that differs from your decoy.'};
  }
  // Read prefs under the CURRENT key before it is destroyed — otherwise the
  // next unlock derives a PIN key that can't decrypt them and healPrefs
  // silently resets homepage/wipe-interval to defaults.
  let prefs = null;
  const oldKey = (uuid === activeProfileUuid && activeProfileKey)
    ? activeProfileKey
    : await profileManager.resolveKey(profile);
  if (oldKey) {
    try { prefs = await profileManager.readPrefs(uuid, oldKey); } catch {}
  }

  if (!prefs || !Object.keys(prefs).length)
    return {ok:false,error:'Could not read profile settings. The PIN was left unchanged.'};
  const snapshots = tabSnapshotManager || createSnapshotManager(dir,oldKey);
  if ((await snapshots.read())?.unavailable)
    return {ok:false,error:'Could not read saved tabs. The PIN was left unchanged.'};
  const newKey = await setPin(dir, pin);

  // Re-encrypt prefs under the PIN-derived key and destroy the stored key
  // material — leaving keySafe/keyBase64 in the index would let anyone
  // recover the profile key without the PIN (defeats PIN-at-rest protection).

  await profileManager.writePrefs(uuid, prefs, newKey);
  await profileManager.updateProfile(uuid, {
    hasPin: true,
    // Dot count for the PIN overlay. Length (4–6) is weak metadata; the
    // overlay would reveal it on unlock anyway.
    pinLength: String(pin).length,
    keySafe: null
  });

  // Stay on the same write queue, including changes received while setting the PIN.
  let tabsFailed = false;
  if (oldKey) {
    orion.rekey(dir,oldKey,newKey);
    try { await snapshots.rekey(oldKey,newKey); } catch { tabsFailed = true; }
  }

  // Keep the live session working with the new key
  if (uuid === activeProfileUuid) {
    activeProfileKey = newKey;
    activeProfileHasPin = true;
    sendGlobalProfileWindows('profile:active', {uuid,name:activeProfileName,color:activeProfileColor,hasPin:true,pinLength:String(pin).length});
    tabSnapshotManager = snapshots;
  }

  // Profile gained a PIN — it must leave the New Profile Window submenu,
  // and any open isolated window for it must close (PIN-less-only invariant).
  refreshAppMenu().catch(() => {});
  for (const ws of [...windows.values()]) {
    if (ws.profile?.uuid === uuid) { try { ws.win.close(); } catch {} }
  }
  return { ok: true, ...(tabsFailed ? {tabsFailed:true} : {}) };
});

handleAuth('pin:set-decoy', async (e, { uuid, pin, current }) => {
  if (!activeProfileHasPin || uuid !== activeProfileUuid || winStateFor(e.sender).profile) return {ok:false,error:'Set a PIN first.'};
  const checked = await checkPin(uuid, current, true);
  if (checked.result !== 'valid') return {ok:false, ...checked};
  if (!/^\d{4,6}$/.test(String(pin))) return { ok: false, error: 'PIN must be 4–6 digits' };
  // The decoy must be the same length as the real PIN: the overlay
  // auto-submits at the real PIN's length, and a length difference would be
  // observable (breaking deniability) or make the decoy un-enterable.
  const profile = await profileManager.getProfile(uuid);
  if (!profile) return { ok: false, error: 'Profile not found' };
  if (profile.pinLength && String(pin).length !== profile.pinLength) {
    return { ok: false, error: `Decoy PIN must match your real PIN length (${profile.pinLength} digits)` };
  }
  const dir = profileManager.profileDir(uuid);
  if (!profile.hasPin || await verifyPin(dir,pin) === 'valid') return {ok:false,error:'Choose a different PIN from your real one.'};
  const target = profile.decoyTargetUuid && await profileManager.getProfile(profile.decoyTargetUuid);
  const decoy = target || await profileManager.createProfile({name:'Personal',hidden:true});
  await setDecoyPin(dir, pin);
  await profileManager.updateProfile(uuid, { hasDecoy:true, decoyTargetUuid:decoy.uuid });
  return { ok: true };
});

// Settings → main-process flags
listen('settings:wipe-on-quit', (_e, enabled) => {
  if (wipeOnQuit === Boolean(enabled)) return;
  wipeOnQuit = Boolean(enabled);
  if (!rememberSignIns) notifyStoragePolicy();
});
listen('settings:require-vpn',     (_e, enabled) => { requireProxy = enforceProxy || Boolean(enabled); broadcast('network:status',networkStatus()); });
listen('settings:link-sanitiser',  (_e, enabled) => { linkSanitiserEnabled = Boolean(enabled); });
listen('settings:redirect-block',  (_e, enabled) => { redirectBlockEnabled = Boolean(enabled); });
listen('settings:https-only',      (_e, enabled) => { httpsOnlyEnabled = Boolean(enabled); });
listen('settings:tracker-block',   (_e, enabled) => { trackerBlockEnabled = Boolean(enabled); });
listen('settings:auto-lock',       (_e, enabled) => { autoLockOnSleep = Boolean(enabled); });
listen('settings:report-reset',    (_e, enabled) => { reportResetOnWipe = Boolean(enabled); });

function lockGlobal(reason) {
  if (!activeProfileHasPin) return;
  isScreenLocked = true;
  telegram.lock(alertPrefs.locked);
  sendGlobalProfileWindows('telegram:changed');
  inboxChanged();
  updatePreviewMode();
  updatePower();
  desktop.clear();
  lockEpoch++;
  sessionEpoch++;
  setVaultMode('locked');
  retainedRoute = alertPrefs.locked && ghost.phase === 'connected' &&
    [...alertTabs.keys()].some(wc => eligibleDiscordTab(wc));
  if (!retainedRoute) ghost.stop().catch(()=>{});
  for (const ws of windows.values()) {
    if (ws.profile || ws.win.isDestroyed()) continue;
    for (const view of ws.tabViews.values()) {
      if (ws.win.contentView.children.includes(view)) ws.win.contentView.removeChildView(view);
    }
    ws.win.webContents.focus();
  }
  sendGlobalProfileWindows('security:lock',{reason});
}
listen('security:lock-now', e => { if (!winStateFor(e.sender).profile) lockGlobal('inactivity'); });

handleAuth('security:unlock', async (e, {uuid,pin}) => {
  const epoch = lockEpoch;
  if (winStateFor(e.sender).profile || uuid !== activeProfileUuid || !activeProfileHasPin) return {result:'busy'};
  const checked = await checkPin(uuid,pin);
  if (!['valid', 'decoy'].includes(checked.result)) return checked;
  if (checked.result === 'decoy' || !activeProfileKey) {
    const change = await switchActive({uuid,pin}, checked.result);
    if (!['ok','decoy'].includes(change.result)) return change;
  }
  if (checked.result === 'valid' && (await profileManager.getProfile(uuid))?.pinLength !== pin.length) {
    await profileManager.updateProfile(uuid, {pinLength:pin.length});
  }
  if (checked.result === 'valid' && !proxyUrl && !routingError) await ghost.resume();
  if (lockEpoch !== epoch || quitting || panicPromise) return { result:'busy', error:'Unlock interrupted. Please try again.' };
  const wasGloballyLocked=isScreenLocked;
  isScreenLocked = false;
  if (wasGloballyLocked) for (const ws of windows.values()) {
    if (!ws.profile && !ws.win.isDestroyed() && ws.win.webContents!==e.sender)
      ws.win.webContents.send('security:unlocked');
  }
  if (discordWorkspace) {
    sendGlobalProfileWindows('discord:workspace-changed');
    inboxChanged();
  }
  updatePreviewMode();
  retainedRoute = false;
  notifyStoragePolicy();
  notifyAlertPrefs();
  flushNotificationQueue();
  return checked;
});

// Keep a single writer for all regular windows. Isolated profiles and
// secondary windows that never received a tab cannot replace this layout.
function saveWorkspace() {
  const primary=mainWindow && windows.get(mainWindow.id);
  const parts=workspaceParts || (primary?.saved ? [primary.saved] : null);
  if (!parts || !tabSnapshotManager) return;
  const {tabs,activeIndex,detached}=tabTransfer.packLayout(parts,windows);
  if (!tabs.length) clearActiveSnapshot().catch(()=>{});
  else tabSnapshotManager.write(tabs,activeIndex,detached);
}

listen('tabs:snapshot', (e, { tabs, activeIndex, remember }) => {
  if (quitting || isScreenLocked || profileSwitchInProgress || resetting || panicPromise) return;
  const ws = winStateFor(e.sender);
  if (!ws || ws.profile) return;
  if (remember===false) {clearActiveSnapshot().catch(()=>{});return;}
  ws.saved={tabs,activeIndex};
  if (workspaceParts && ws.part!==null) workspaceParts[ws.part]=ws.saved;
  else if (ws.win!==mainWindow && !ws.extraNumber) return;
  saveWorkspace();
});

handle('tabs:restore', async e => {
  const ws=winStateFor(e.sender);
  if (!ws || ws.profile || isScreenLocked || !tabSnapshotManager) return null;
  if (ws.extraNumber) return ws.saved || null;
  if (ws.win!==mainWindow) return ws.part!==null ? workspaceParts?.[ws.part] || null : null;
  if (workspaceParts) return workspaceParts[0];
  if (ws.saved) return ws.saved;
  const manager=tabSnapshotManager;
  const snapshot=await manager.read();
  const valid=()=>!isScreenLocked && manager===tabSnapshotManager && !resetting &&
    !profileSwitchInProgress && !panicPromise && !quitting && !ws.win.isDestroyed();
  if (!valid()) return null;
  if (snapshot?.unavailable) return snapshot;
  const {base,detached}=tabTransfer.unpackLayout(snapshot);
  if (discordWorkspace) {
    workspaceParts=discord.distribute(base,workspacePrefs.split);
    ws.saved=workspaceParts[0];
    for (let i=1;i<workspaceParts.length;i++) {
      if (!valid()) return null;
      if (workspaceParts[i].tabs.length && ![...windows.values()].some(w=>w.part===i))
        await createBrowserWindow(null,i);
    }
  } else ws.saved=base || {tabs:[],activeIndex:0};
  // Seed every group before any child renderer can post a partial startup
  // snapshot. Window IDs change between launches, so rebind Move Tab Back.
  const parents=new Map([[1,ws.win.id]]);
  for (const w of windows.values()) if (w.part!==null) parents.set(w.part+1,w.win.id);
  const restored=[];
  for (const group of detached) {
    if (!valid()) return null;
    const win=await createBrowserWindow(null,null,null,group);
    parents.set(group.number,win.id);
    restored.push([windows.get(win.id),group.from]);
  }
  for (const [child,from] of restored) child.returnTo=parents.get(from) || ws.win.id;
  if (discordWorkspace) sendGlobalProfileWindows('discord:workspace-changed');
  return ws.saved;
});


// Screenshot protection toggle — applies to every open window, and the flag
// is used for windows created later
handle('security:set-content-protection', (_e, enabled) => {
  contentProtectionEnabled = Boolean(enabled);
  // Update the primary and all other windows.
  screenshotSecurity.applyContentProtection(contentProtectionEnabled);
  // All other windows directly
  for (const ws of windows.values()) {
    if (ws.win !== mainWindow && !ws.win.isDestroyed()) {
      try { ws.win.setContentProtection(contentProtectionEnabled); } catch {}
    }
  }
  return { ok: true, enabled: contentProtectionEnabled };
});

// Safe screenshot capture — captures the window that requested it
handle('screenshot:capture', async (e) => {
  const requestingWin = BrowserWindow.fromWebContents(e.sender);
  const epoch = sessionEpoch;
  const frame = await screenshotSecurity.captureWindowFrame(requestingWin);
  if (epoch !== sessionEpoch || isScreenLocked || resetting || panicPromise) return null;
  return frame;
});

handle('screenshot:save', async (e, { dataUrl }) => {
  const epoch=sessionEpoch;
  try {
    // Strip EXIF and metadata before saving
    const cleanDataUrl = stripDataUrlMetadata(dataUrl);
    const base64 = cleanDataUrl.replace(/^data:image\/\w+;base64,/, '');
    const buf = Buffer.from(base64, 'base64');
    const { dialog } = require('electron');
    const target = (await dialog.showSaveDialog({
      defaultPath: `ram-screenshot-${Date.now()}.png`,
      filters: [{ name: 'PNG Image', extensions: ['png'] }]
    })).filePath;
    if (!target || epoch!==sessionEpoch || isScreenLocked || resetting || quitting ||
        panicPromise || e.sender.isDestroyed()) return { ok: false, reason: 'cancelled' };
    await require('node:fs/promises').writeFile(target, buf);
    return { ok: true, filePath: target };
  } catch (err) {
    return { ok: false, reason: err.message };
  }
});

// Privacy report
handle('privacy:get-report', () => getPrivacyReport());
handle('privacy:reset-report', () => { resetPrivacyReport(); return { ok: true }; });

