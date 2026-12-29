
'use strict';
const $ = (s) => document.querySelector(s);
const $$ = (s) => document.querySelectorAll(s);
const hasBridge = Boolean(window.phantom);
if (hasBridge) document.body.classList.add('electron');

// ── Constants ─────────────────────────────────────────────────────────────────
const SEARCH_ENGINES = {
  ddg:       'https://duckduckgo.com/?q=',
  brave:     'https://search.brave.com/search?q=',
  startpage: 'https://www.startpage.com/search?q=',
  google:    'https://www.google.com/search?q=',
};
const DEFAULT_SEARCH_URL = SEARCH_ENGINES.ddg;
const partitionByContainer = {
  default: 'ram-default', work: 'ram-work',
  social: 'ram-social', finance: 'ram-finance', research: 'ram-research'
};
const containerClasses = {
  work: 'container-work', social: 'container-social',
  finance: 'container-finance', research: 'container-research'
};

// ── State ─────────────────────────────────────────────────────────────────────
let tabSeq = 0;
let detachedWindow = false;
let activeTabId = null;
let toastTimer = null;
let currentProfile = null;
let profilePendingUuid = null;
let pinBuffer = '';
let lockScreenMode = false;
let panicClicks = 0;
const tabs = new Map();

// ── Toast ─────────────────────────────────────────────────────────────────────
function showToast(message, duration = 3200) {
  const t = $('#browserToast');
  t.textContent = message;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), duration);
}

// ── Popover / Panel helpers ───────────────────────────────────────────────────
function closeAllPopovers() {
  $$('.popover.open').forEach((p) => p.classList.remove('open'));
}
function openPopover(el) {
  closeAllPopovers();
  el.classList.add('open');
}

// Close popovers on outside click
document.addEventListener('click', (e) => {
  if (!e.target.closest('.popover') && !e.target.closest('#btnPrivacy')) {
    closeAllPopovers();
  }
});

// Shield button → toggle privacy panel
$('#btnPrivacy').addEventListener('click', (e) => {
  e.stopPropagation();
  const p = $('#privacyPanel');
  if (p.classList.contains('open')) { closeAllPopovers(); } else { openPopover(p); }
});

// ── Vault ─────────────────────────────────────────────────────────────────────
function applyVaultIndicator(mode, expiresAt) {
  const ind = $('#vaultIndicator');
  if (!ind) return;
  if (mode === 'session') {
    ind.style.display = 'block'; ind.style.background = 'var(--green)';
  } else if (mode === 'timed') {
    ind.style.display = 'block'; ind.style.background = 'var(--yellow)';
  } else {
    ind.style.display = 'none';
  }
}

function setVaultMode(mode, label, durationMs) {
  $$('.vault-state-option').forEach((o) => o.classList.toggle('active', o.dataset.mode === mode));
  const labels = { locked: 'Locked', session: 'Session', timed: 'Timed' };
  const lbl = labels[mode] || label || mode;
  const sv = $('#statusVault'); if (sv) sv.textContent = lbl;
  const svb = $('#statusVaultBar'); if (svb) svb.textContent = lbl;
  applyVaultIndicator(mode, durationMs ? Date.now() + durationMs : null);
  window.phantom?.vault?.setMode(mode, durationMs).catch((err) => showToast(err.message));
}

if (hasBridge && window.phantom?.vault?.onChange) {
  window.phantom.vault.onChange(({ mode, timedExpired, expiresAt }) => {
    const labels = { locked: 'Locked', session: 'Session', timed: 'Timed' };
    $$('.vault-state-option').forEach((o) => o.classList.toggle('active', o.dataset.mode === mode));
    const lbl = labels[mode] || mode;
    const sv = $('#statusVault'); if (sv) sv.textContent = lbl;
    const svb = $('#statusVaultBar'); if (svb) svb.textContent = lbl;
    applyVaultIndicator(mode, expiresAt);
    if (timedExpired) {
      showToast('Vault timed grant expired — now locked.');
      window.phantom?.notify('RAM Browser', 'Vault timed grant expired — now locked.');
    }
  });
}

$$('.vault-state-option').forEach((o) => {
  o.addEventListener('click', (e) => {
    e.stopPropagation();
    const mode = o.dataset.mode;
    // Use configured timed duration (feature #60)
    const durationMs = mode === 'timed' ? (Number(loadSettings().vaultDuration) || 300) * 1000 : undefined;
    setVaultMode(mode, o.textContent.trim(), durationMs);
  });
});

$('#lockVaultItem').addEventListener('click', (e) => {
  e.stopPropagation();
  setVaultMode('locked', 'Locked');
  closeAllPopovers();
  showToast('Vault locked.');
});

// ── Profiles ─────────────────────────────────────────────────────────────────
async function loadProfiles() {
  if (!hasBridge) return;
  try {
    const [profiles, active] = await Promise.all([
      window.phantom.profiles.list(),
      window.phantom.profiles.active()
    ]);
    renderProfileList(profiles, active?.uuid);
    if (active) { currentProfile = active; updateActiveProfileChip(active); }
  } catch {}
}

function renderProfileList(profiles, activeUuid) {
  const list = $('#profileList');
  if (!list) return;
  list.innerHTML = '';
  for (const p of profiles) {
    const item = document.createElement('div');
    item.className = 'profile-option' + (p.uuid === activeUuid ? ' selected' : '');
    item.dataset.profileUuid = p.uuid;
    const colorDot = document.createElement('span'); colorDot.className = 'pop-color'; colorDot.style.background = p.color || '#a78bfa';
    const nameSpan = document.createElement('span'); nameSpan.style.flex = '1'; nameSpan.textContent = p.name;
    const metaSpan = document.createElement('span'); metaSpan.className = 'pop-meta'; metaSpan.textContent = p.hasPin ? 'PIN' : '';
    item.append(colorDot, nameSpan, metaSpan);
    item.addEventListener('click', (e) => { e.stopPropagation(); handleProfileSwitch(p.uuid, p.hasPin, p.pinLength); });
    list.appendChild(item);
  }
}

function updateActiveProfileChip(profile) {
  const n = profile.name || 'Personal';
  $('#profileList').hidden = !!profile.isolated;
  $('#unlockHiddenBtn').hidden = !!profile.isolated;
  $('#newProfileBtn').hidden = !!profile.isolated;
  const c = profile.color || '#a78bfa';
  const apN = $('#activeProfileName'); if (apN) apN.textContent = n;
  const apC = $('#activeProfileColor'); if (apC) apC.style.background = c;
  const dk = $('#dashProfileKicker'); if (dk) dk.textContent = n;
  const dd = $('#dashProfileDot'); if (dd) dd.style.background = c;
  $$('.profile-option').forEach((el) => el.classList.toggle('selected', el.dataset.profileUuid === profile.uuid));
}

async function handleProfileSwitch(uuid, hasPin, pinLength) {
  closeAllPopovers();
  if (uuid === currentProfile?.uuid) return;
  if (hasPin) {
    profilePendingUuid = uuid;
    lockScreenMode = false;
    preparePinOverlay(pinLength);
    $('#pinOverlay').classList.add('show');
    return;
  }
  if (!hasBridge) return;
  try {
    const result = await window.phantom.profiles.switch(uuid, null);
    if (result.result === 'ok') {
      currentProfile = result.profile;
      updateActiveProfileChip(result.profile);
      resetToDashboard();
      showToast(`Switched to ${result.profile?.name}`);
    }
  } catch (err) { showToast(err.message); }
}

window.phantom?.profiles?.onSwitch?.((profile) => {
  currentProfile = profile;
  if (!lockScreenMode) loadWidgetPrefs();
  updateActiveProfileChip(profile);
  if (!profile.hasPin) document.body.classList.remove('ghost-mode');
});

// ── New Profile modal ─────────────────────────────────────────────────────────
$('#newProfileBtn').addEventListener('click', (e) => {
  e.stopPropagation();
  closeAllPopovers();
  $('#npName').value = '';
  $('#npPin').value = '';
  $('#npPhrase').value = '';
  $('#npHidden').checked = false;
  $('#npPhrase').style.display = 'none';
  $('#newProfileOverlay').style.display = 'flex';
});
$('#npHidden').addEventListener('change', (e) => {
  $('#npPhrase').style.display = e.target.checked ? '' : 'none';
});
$('#npCancelBtn').addEventListener('click', () => { $('#newProfileOverlay').style.display = 'none'; });
$('#npCreateBtn').addEventListener('click', async () => {
  if (!hasBridge) { showToast('Run npm start to create profiles.'); return; }
  const name = $('#npName').value.trim();
  if (!name) { showToast('Enter a profile name.'); return; }
  const pin = $('#npPin').value.trim();
  const hidden = $('#npHidden').checked;
  const phrase = $('#npPhrase').value.trim();
  if (hidden && !phrase) { showToast('Enter an unlock phrase for the hidden profile.'); return; }
  if (pin && !/^\d{4,6}$/.test(pin)) { showToast('PIN must be 4–6 digits.'); return; }
  try {
    const colors = ['#a78bfa','#30d158','#0a84ff','#ff453a','#ffd60a','#ff6b35'];
    const color = $('#npColor').value || colors[Math.floor(Math.random() * colors.length)];
    const profile = await window.phantom.profiles.create({ name, color, hidden, pin });
    if (hidden && phrase) await window.phantom.profiles.setUnlockPhrase(profile.uuid, phrase);
    $('#newProfileOverlay').style.display = 'none';
    showToast(`Profile "${name}" created.`);
    await loadProfiles();
  } catch (err) { showToast(err.message); }
});

// ── Unlock hidden profile modal ───────────────────────────────────────────────
$('#unlockHiddenBtn').addEventListener('click', (e) => {
  e.stopPropagation();
  closeAllPopovers();
  $('#uhPhrase').value = '';
  $('#unlockHiddenOverlay').style.display = 'flex';
});
$('#uhCancelBtn').addEventListener('click', () => { $('#unlockHiddenOverlay').style.display = 'none'; });
$('#uhUnlockBtn').addEventListener('click', async () => {
  if (!hasBridge) { showToast('Run npm start.'); return; }
  const phrase = $('#uhPhrase').value.trim();
  if (!phrase) { showToast('Enter the unlock phrase.'); return; }
  try {
    const result = await window.phantom.profiles.unlockHidden(phrase);
    if (!result.found) { showToast('No hidden profile matched that phrase.'); return; }
    $('#unlockHiddenOverlay').style.display = 'none';
    if (result.needsPin) return handleProfileSwitch(result.uuid,true,result.pinLength);
    currentProfile = result.profile;
    updateActiveProfileChip(result.profile);
    resetToDashboard();
    showToast(`Unlocked: ${result.profile.name}`);
  } catch (err) { showToast(err.message); }
});

// ── PIN overlay ───────────────────────────────────────────────────────────────
function updatePinDots() {
  $$('.pdot').forEach((d, i) => d.classList.toggle('filled', i < pinBuffer.length));
}

// Render one dot slot per PIN digit (4–6). Legacy profiles without a stored
// pinLength fall back to 6 slots + Enter-to-submit; the length self-heals in
// the main process on the first successful unlock.
let pinExpectedLength = 6;
function preparePinOverlay(len) {
  $('#browserToast').classList.remove('show');
  $('#browserToast').textContent = '';
  clearPrivateBanner();
  $('#lockedAlert').hidden = true;
  pinExpectedLength = (len >= 4 && len <= 6) ? len : 6;
  const dots = $('.pin-dots');
  if (dots && dots.children.length !== pinExpectedLength) {
    dots.innerHTML = '';
    for (let i = 0; i < pinExpectedLength; i++) {
      const d = document.createElement('span');
      d.className = 'pdot';
      dots.appendChild(d);
    }
  }
  pinBuffer = '';
  updatePinDots();
}

document.addEventListener('keydown', (e) => {
  if (e.key === 'F12') {
    const wv = activeTab()?.webview;
    if (wv) { wv.isDevToolsOpened() ? wv.closeDevTools() : wv.openDevTools(); }
    return;
  }
  if (!$('#pinOverlay').classList.contains('show')) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  if (e.key >= '0' && e.key <= '9') {
    if (pinBuffer.length >= pinExpectedLength) return;
    pinBuffer += e.key;
    updatePinDots();
    if (pinBuffer.length === pinExpectedLength) submitPin();
  } else if (e.key === 'Enter') {
    // Fallback for legacy profiles showing 6 slots with a shorter PIN
    if (pinBuffer.length >= 4) submitPin();
  } else if (e.key === 'Backspace') {
    pinBuffer = pinBuffer.slice(0, -1);
    updatePinDots();
  } else if (e.key === 'Escape' && !lockScreenMode) {
    $('#pinOverlay').classList.remove('show');
    profilePendingUuid = null;
    pinBuffer = '';
  }
});

async function submitPin() {
  if (!hasBridge) return;
  const pin = pinBuffer;
  pinBuffer = ''; updatePinDots();
  try {
    if (lockScreenMode) {
      const { result: r, error } = await window.phantom.security.unlock(currentProfile?.uuid, pin);
      if (r === 'valid' || r === 'decoy') {
        lockScreenMode = false;
        if (discordSlots.size) await refreshWorkspace();
        $('#lockedAlert').hidden = true;
        $('#pinOverlay').classList.remove('show');
        hideFocusBlur();
        if (awaitingStartup && r === 'valid') await startBrowsing();
        else if (r === 'valid') for (const t of tabs.values()) {
          if (t.deferred && slotFor(t) && isDiscordTab(t)) {
            clearTimeout(t.pendingStart);
            scheduleDiscordLoad(t);
          }
        }
        awaitingStartup = false;
      } else {
        showToast(error || 'Unable to unlock. Try again.', 6000);
      }
    } else if (profilePendingUuid) {
      const result = await window.phantom.profiles.switch(profilePendingUuid, pin);
      if (result.result === 'ok' || result.result === 'decoy') {
        profilePendingUuid = null;
        currentProfile = result.profile;
        $('#pinOverlay').classList.remove('show');
        updateActiveProfileChip(result.profile);
        resetToDashboard();
        showToast(`Switched to ${result.profile?.name}`);
      } else {
        showToast(result.error || 'Unable to unlock. Try again.', 6000);
      }
    }
  } catch (err) { showToast(err.message); }
}

$('#closePin').addEventListener('click', () => {
  if (lockScreenMode) return;
  $('#pinOverlay').classList.remove('show');
  profilePendingUuid = null; pinBuffer = '';
});

// ── Wipe engine ───────────────────────────────────────────────────────────────
function applyWipeCountdown(data) {
  const off = storageState?.hours === 0;
  $('#statusWipeLabel').textContent = $('#dashWipeLabel').textContent = off ? '' : 'Wipe in ';
  if (off) {
    $('#statusWipe').textContent = $('#dashWipe').textContent = 'Auto-wipe off';
    $('#panelWipeTime').textContent = 'Off';
    $('#reportResetPanel').textContent = '';
    return;
  }
  const fmt = data?.formatted || '--:--:--';
  const short = fmt.length >= 5 ? fmt.slice(0, 5) : fmt;
  const sw = $('#statusWipe'); if (sw) sw.textContent = fmt;
  const dw = $('#dashWipe'); if (dw) dw.textContent = fmt;
  const pw = $('#panelWipeTime'); if (pw) pw.textContent = short;
  const rp = $('#reportResetPanel'); if (rp) rp.textContent = fmt.slice(0, 5);
}

function updatePrivacyReport(report) {
  if (!report) return;
  const { blocked = 0, sanitised = 0, mediaBlocked = 0 } = report;
  const set = (id, v) => { const el = $(id); if (el) el.textContent = v; };
  set('#reportBlocked',      blocked.toLocaleString());
  set('#panelReportBlocked',   blocked.toLocaleString());
  set('#panelReportSanitised', sanitised.toLocaleString());
  set('#panelReportMedia',     mediaBlocked.toLocaleString());
  const total = blocked + sanitised + mediaBlocked;
  const badge = $('#reportBadge');
  if (badge) { badge.textContent = total > 99 ? '99+' : String(total); badge.style.display = total > 0 ? '' : 'none'; }
}

async function pollPrivacyReport() {
  if (!hasBridge) return;
  try { updatePrivacyReport(await window.phantom.privacy.getReport()); } catch {}
}

async function initWipe() {
  if (!hasBridge) return;
  try { const d = await window.phantom.wipe.getCountdown(); if (d) applyWipeCountdown(d); } catch {}
  window.phantom.wipe.onCountdown((d) => applyWipeCountdown(d));
  window.phantom.wipe.onWipeDone(() => {
    resetPanicUI();
    showToast('Session cleared.');
    applyWipeCountdown({ formatted: '--:--:--' });
    pollPrivacyReport();
  });
  pollPrivacyReport();
  if (window._privacyPollInterval) clearInterval(window._privacyPollInterval);
  window._privacyPollInterval = setInterval(pollPrivacyReport, 15000);
}

$('#wipeNowPanelBtn')?.addEventListener('click', async () => {
  if (!hasBridge) { showToast('Run npm start to use wipe.'); return; }
  try { await window.phantom.wipe.triggerNow(); showToast('Wipe triggered.'); closeAllPopovers(); } catch (err) { showToast(err.message); }
});

function syncWipeInterval(hours) {
  const s = $('#wipeIntervalPanelSelect');
  const opt = s?.querySelector(`option[value="${hours}"]`);
  if (opt) opt.selected = true;
  $('#sWipeInterval').value = String(hours);
}

let storageState;
function displayStorage(state) {
  storageState = state;
  const {remember, isolated, writable, hours, wipeOnQuit} = state;
  $('#sRemember').checked = remember;
  $('#sRemember').disabled = !writable;
  $('#storageTitle').textContent = isolated ? 'Private window' : 'Profile storage';
  $('#storageChip').textContent = remember ? 'Persistent' : 'Private';
  $('#storageChip').dataset.saved = String(remember);
  $('#sWipeOnQuit').checked = wipeOnQuit;
  $('#sWipeOnQuit').disabled = !writable;
  for (const id of ['#sWipeInterval','#wipeIntervalPanelSelect']) {
    $(id).disabled = !writable;
    $(id).querySelector('[value="0"]').hidden = !remember;
  }
  syncWipeInterval(hours);
  const warning = remember && (wipeOnQuit || hours > 0);
  $('#storageDetails').dataset.warning = String(warning);
  $('#storageDetails').textContent = isolated ? 'This isolated window always uses temporary storage.' :
    !writable ? 'Storage settings are unavailable in this session.' :
    warning ? 'Saved sign-ins will be cleared' + (wipeOnQuit ? ' when you quit RAM' : '') +
      (hours ? (wipeOnQuit ? ' or' : '') + ' every ' + hours + (hours === 1 ? ' hour' : ' hours') : '') + '.' :
    remember ? 'Persistent mode keeps each session separate. Use a profile PIN to lock RAM. Panic and Wipe Now clear saved sign-ins. CyberGhost routing is temporary.' :
      'Private mode uses memory only for site data. Turn this on before signing in to sites you want to keep.';
  phantom.wipe.getCountdown().then(applyWipeCountdown);
}
async function refreshStorage() {
  if (hasBridge) displayStorage(await phantom.storage.get());
}
if (hasBridge) {
  phantom.storage.onChange(displayStorage);
  refreshStorage();
}
$('#storageChip').onclick = () => { openSettings(); $('[data-section="privacy"]').click(); };
$('#sRemember').onchange = async e => {
  const enabled = e.target.checked;
  e.target.disabled = true;
  try {
    const result = await phantom.storage.remember(enabled);
    if (result.ok) showToast(enabled ? 'Persistent mode on. Sign in to your sites now.' : 'Saved sign-ins cleared. Private mode on.');
    else if (!result.canceled) showToast(result.error || 'Could not change storage mode.');
  } catch { showToast('Could not change storage mode.'); }
  finally { await refreshStorage(); }
};
for (const id of ['#sWipeInterval','#wipeIntervalPanelSelect']) {
  $(id).onchange = async e => {
    try {
      const r = await phantom.wipe.setInterval(Number(e.target.value));
      if (!r?.ok) showToast('Could not update the wipe schedule.');
    } catch { showToast('Could not update the wipe schedule.'); }
    finally { await refreshStorage(); }
  };
}

// Ghost mode
function initGhostMode() {
  if (!hasBridge) return;
  window.phantom.privacy.onGhostMode(({ active }) => {
    if (active) {
      resetToDashboard();
      document.body.classList.add('ghost-mode');
      lockScreenMode = false; $('#pinOverlay').classList.remove('show');
    }
  });
}

// ── Security ──────────────────────────────────────────────────────────────────
let blurDelayTimer    = null;   // fires to show the blur overlay
let blurAutoLockTimer = null;   // fires to show PIN lock after blur is visible

function showFocusBlur() {
  const s = loadSettings();
  const blurDelay = s.blurDelay ?? 300;
  if (blurDelay === 'disabled') return;            // blur fully disabled

  clearTimeout(blurDelayTimer);
  clearTimeout(blurAutoLockTimer);

  const delaySec = Number(blurDelay);              // 0 = immediately

  blurDelayTimer = setTimeout(() => {
    if (hasBridge && activeTabId) { const t = tabs.get(activeTabId); if (t?.url) phantom.tabViews.hide(activeTabId); }
    $('#focusBlurOverlay').classList.add('show');

    // Now schedule the PIN lock
    const lockSec = s.blackoutTimeout === 'disabled' ? 0 : Number(s.blackoutTimeout ?? 120);
    if (currentProfile?.hasPin && s.autoLock !== false && lockSec > 0) {
      blurAutoLockTimer = setTimeout(() => {
        if ($('#focusBlurOverlay').classList.contains('show')) {
          window.phantom.security.lock();
        }
      }, lockSec * 1000);
    }
  }, delaySec * 1000);
}

function hideFocusBlur() {
  clearTimeout(blurDelayTimer);
  clearTimeout(blurAutoLockTimer);
  $('#focusBlurOverlay').classList.remove('show');
  if (hasBridge && activeTabId) { const t = tabs.get(activeTabId); if (t?.url && !overlayOpen()) phantom.tabViews.show(activeTabId, getContentBounds()); }
}

function hideAllTabViews() {
  if (!hasBridge) return;
  for (const tab of tabs.values()) { if (tab.url) phantom.tabViews.hide(tab.id); }
}

function initSecurity() {
  if (!hasBridge) return;
  phantom.security.onUnlock(async()=>{
    if (!lockScreenMode) return;
    lockScreenMode=false;
    $('#lockedAlert').hidden=true;
    $('#pinOverlay').classList.remove('show');
    hideFocusBlur();
    if (discordSlots.size) await refreshWorkspace();
    if (awaitingStartup) await startBrowsing();
    else for(const t of tabs.values()) if (t.deferred && slotFor(t) && isDiscordTab(t)) {
      clearTimeout(t.pendingStart);
      scheduleDiscordLoad(t);
    }
  });
  window.phantom.security.onLock(() => {
    clearScreenshot();
    lockScreenMode = true; preparePinOverlay(currentProfile?.pinLength);
    hideAllTabViews();
    $('#focusBlurOverlay').classList.add('show');
    $('#pinOverlay').classList.add('show');
    setVaultMode('locked', 'Locked');
  });
  window.phantom.security.onFocus((focused) => { if (focused) hideFocusBlur(); else showFocusBlur(); });
  const _s = loadSettings();
  window.phantom.security.setContentProtection(_s.screenProtect !== false).catch(() => {});
}

// ── Tab snapshot ──────────────────────────────────────────────────────────────
let _snapshotDebounceTimer = null;
let restoreBlocked = false;
function snapshotTabs() {
  // Coalesce this event loop turn. Main handles disk debounce and quit.
  clearTimeout(_snapshotDebounceTimer);
  _snapshotDebounceTimer = setTimeout(_doSnapshotTabs, 0);
}
function _doSnapshotTabs() {
  if (!hasBridge || lockScreenMode || awaitingStartup || restoreBlocked) return;
  const remember = loadSettings().restoreTabs !== false;
  const tabArr = [...tabs.values()].filter((t) => !t.excludeFromRestore && remember).map((t) => ({ tabId:t.id, url: t.url || '', title: t.title || 'New Tab', container: t.container || 'default', deferred:!!t.deferred }));
  const activeIdx = Math.max(0, [...tabs.values()].filter(t=>!t.excludeFromRestore).findIndex((t) => t.id === activeTabId));
  window.phantom.tabs.snapshot(tabArr, activeIdx, remember);
}

async function restoreTabs() {
  if (!hasBridge) return;
  if (loadSettings().restoreTabs === false) return;
  try {
    const snap = await window.phantom.tabs.restore();
    if (snap?.unavailable) throw Error('Saved tabs unavailable');
    if (!snap?.tabs?.length) return;
    if (!snap.tabs[snap.activeIndex]) snap.activeIndex = 0;
    for (const tab of tabs.values()) { tab.el?.remove(); }
    tabs.clear(); activeTabId = null;
    $('#webviewLayer').replaceChildren();
    snap.tabs.forEach((t, i) => createTab({ title: t.title || 'Tab', url: t.url || '', container: t.container || 'default', deferred:!!t.deferred, active: i === (snap.activeIndex ?? 0) }));
  } catch {
    restoreBlocked = true;
    showToast('Could not restore saved tabs. Tab saving is paused. Restart to retry, or turn off tab restore in Settings to discard the saved list.',12000);
  }
}

// ── URL helpers ───────────────────────────────────────────────────────────────
function normalizeAddress(input) {
  const v = input.trim();
  if (!v) return '';
  if (/^(file|javascript|data|phantom|chrome|blob):/i.test(v)) { showToast('Only web addresses are supported.'); return ''; }
  if (/^https?:\/\//i.test(v)) { if (URL.canParse(v)) return v; showToast('Invalid address.'); return ''; }
  if (/^(localhost|127\.|10\.|192\.168\.|\[?::1\]?)/i.test(v)) return `http://${v}`;
  if (/^[a-z0-9.-]+\.[a-z]{2,}(:\d+)?(\/.*)?$/i.test(v)) return `https://${v}`;
  const engine = SEARCH_ENGINES[loadSettings().searchEngine] || DEFAULT_SEARCH_URL;
  return `${engine}${encodeURIComponent(v)}`;
}

function titleFromUrl(url) {
  try { return new URL(url).hostname.replace(/^www\./, '') || 'New Tab'; } catch { return 'New Tab'; }
}

function favText(title) { return (title.replace(/^https?:\/\//, '').trim()[0] || 'R').toUpperCase(); }
function activeTab() { return tabs.get(activeTabId); }

// ── Tab rendering ─────────────────────────────────────────────────────────────
const discordSlots = new Map();
const discordContainers = ['default','work','social','research'];
let nextDiscordLoad = 0;
function slotFor(tab) { return discordSlots.get(tab.container); }
function scheduleDiscordLoad(tab) {
  // Stagger startup so restoring twenty independent renderers does not
  // block the tab strip. Selecting a waiting tab loads it immediately.
  const now = performance.now();
  nextDiscordLoad = Math.max(now,nextDiscordLoad)+1000;
  tab.deferred = true;
  tab.pendingStart = setTimeout(()=>{
    if (tabs.get(tab.id)===tab && tab.deferred && !lockScreenMode) navigateTab(tab,tab.url,false);
  },nextDiscordLoad-now);
}
function isDiscordTab(tab) {
  return tab.url?.startsWith('https://discord.com/') && (discordContainers.includes(tab.container) || !!slotFor(tab));
}

// A title count can describe activity in a muted channel. Use it only for
// the tab strip, never to generate a sound, desktop card or Telegram post.
function renderUnreadBadge(tab) {
  tab.el.removeAttribute('data-alert');
  if (!workspace || !isDiscordTab(tab) || !slotFor(tab) || lockScreenMode) return;
  const match = /^\s*\(([1-9]\d{0,5}\+?)\)\s*Discord\b/i.exec(tab.title);
  const count = match?.[1] || workspace.badges[tab.id];
  if (!count) return;
  const label = match ? count+' unread on Discord' :
    count+(count===1 ? ' new notification' : ' new notifications');
  const badge = document.createElement('span');
  badge.className = 'tab-unread';
  badge.textContent = parseInt(count,10)>99 ? '99+' : count;
  badge.setAttribute('aria-hidden','true');
  tab.el.title += ' · '+label;
  tab.el.setAttribute('aria-label',tab.el.title);
  tab.el.dataset.alert = badge.textContent;
  tab.el.append(badge);
}
function openDiscordTabs(elsewhere=[]) {
  if (!hasBridge || lockScreenMode || $('#pinOverlay').classList.contains('show')) return;
  const blank = tabs.size===1 && !activeTab()?.url ? activeTab() : null;
  closeSettings();
  closeAllPopovers();
  const targets = discordSlots.size ? [...discordSlots.keys()] : discordContainers;
  const index=workspace?.index;
  const ids=workspace?.divided && index!=null ? targets.slice(index*5,index*5+5) : targets;
  const opened = ids.filter(id=>!elsewhere.includes(id)).map(container=>{
    const existing = [...tabs.values()].find(t=>t.container===container && isDiscordTab(t));
    if (existing?.deferred && !existing.pendingStart) navigateTab(existing,existing.url,false);
    return existing || createTab({url:'https://discord.com/app',container,active:false});
  });
  if (!opened.length) return;
  activateTab(opened[0].id);
  if (blank) closeTab(blank.id);
  snapshotTabs();
}

function renderTab(tab) {
  const cls = ['tab'];
  const slot = slotFor(tab);
  const group = slot?.group || tab.container;
  if (containerClasses[group]) cls.push(containerClasses[group]);
  if (slot && isDiscordTab(tab)) cls.push('account-tab');
  if (tab.id === activeTabId) cls.push('active');
  tab.el.className = cls.join(' ');

  const fav = document.createElement('span');
  fav.className = 'favicon';
  fav.style.background = typeof tab.color === 'string' && tab.color.startsWith('linear') ? 'var(--accent)' : (tab.color || 'var(--accent)');
  fav.style.color = 'white';
  fav.textContent = tab.url ? favText(tab.title) : '';
  fav.classList.toggle('empty',!tab.url);
  tab.el.title = tab.title;
  tab.el.removeAttribute('aria-label');

  const ttl = document.createElement('span');
  ttl.className = 'title';
  ttl.textContent = tab.loading ? 'Loading…' : tab.title;

  const cls2 = document.createElement('button');
  cls2.setAttribute('aria-label','Close tab');
  cls2.className = 'close';
  cls2.textContent = '×';

  if (slot || isDiscordTab(tab)) {
    const label = slot?.label || tab.container[0].toUpperCase()+tab.container.slice(1);
    tab.el.title = label+' · '+tab.title;
    const badge = document.createElement('span');
    badge.className = 'discord-container';
    badge.textContent = slot?.name || slot?.short || label;
    if (slot?.name) tab.el.classList.add('named-tab');
    badge.style.setProperty('--tint','var(--c-'+group+')');
    if (slot) tab.el.setAttribute('aria-label',tab.el.title);
    tab.el.replaceChildren(badge,ttl,cls2);
  } else tab.el.replaceChildren(fav, ttl, cls2);
  renderUnreadBadge(tab);
}

// ── Tab context menu ──────────────────────────────────────────────────────────
let _ctxTabId = null;

function showTabContextMenu(tabId, x, y) {
  _ctxTabId = tabId;
  $('#ctxCustomize').hidden = !workspace || !discordSlots.has(tabs.get(tabId)?.container);
  const tab = tabs.get(tabId);
  const lbl = $('#ctxForgetLabel'); if (lbl && tab) lbl.textContent = tab.excludeFromRestore ? 'On' : 'Off';
  const menu = $('#tabContextMenu');
  $('#ctxMoveWindow').hidden = !hasBridge || !!currentProfile?.isolated;
  $('#ctxMoveBack').hidden = !detachedWindow;
  menu.classList.add('open');
  menu.style.left = Math.max(4,Math.min(x,innerWidth-menu.offsetWidth-5))+'px';
  menu.style.top = Math.max(4,Math.min(y,innerHeight-menu.offsetHeight-5))+'px';
}

function hideTabContextMenu() { $('#tabContextMenu').classList.remove('open'); _ctxTabId = null; }

document.addEventListener('click', (e) => { if (!e.target.closest('#tabContextMenu')) hideTabContextMenu(); }, true);

$$('#tabContextMenu [data-container]').forEach((item) => {
  item.addEventListener('click', () => {
    if (!_ctxTabId) return;
    const tab = tabs.get(_ctxTabId);
    if (!tab) return;
    const nc = item.dataset.container;
    if (nc === tab.container) { hideTabContextMenu(); return; }
    tab.container = nc;
    updateToolbarForTab(tab);
    snapshotTabs();
    if (tab.url) navigateTab(tab, tab.url);
    renderTab(tab);
    hideTabContextMenu();
    showToast(`Moved to ${nc}.`);
  });
});

$('#ctxWipeContainer').addEventListener('click', () => {
  if (!_ctxTabId) return;
  const tab = tabs.get(_ctxTabId);
  if (!tab) return;
  if (hasBridge) window.phantom.wipe.container(tab.container).then(result=>{
    showToast(result?.ok ? `${tab.container} container wiped.` : 'Container wipe failed.');
  }).catch(()=>showToast('Container wipe failed.'));
  hideTabContextMenu();
});

$('#ctxForgetOnWipe').addEventListener('click', () => {
  if (!_ctxTabId) return;
  const tab = tabs.get(_ctxTabId);
  if (!tab) return;
  tab.excludeFromRestore = !tab.excludeFromRestore;
  $('#ctxForgetLabel').textContent = tab.excludeFromRestore ? 'On' : 'Off';
  snapshotTabs();
  showToast(tab.excludeFromRestore ? 'Tab excluded from startup restore.' : 'Tab eligible for startup restore.');
  hideTabContextMenu();
});

async function moveTab(tab,action,point) {
  hideTabContextMenu();
  if (!hasBridge || !tab || tab.moving || lockScreenMode || awaitingStartup ||
      currentProfile?.isolated || $('#pinOverlay').classList.contains('show')) return;
  tab.moving=true;
  clearTimeout(tab.pendingStart);
  tab.el.classList.add('moving');
  _doSnapshotTabs();
  const {id,url,title,container,failed,deferred,excludeFromRestore}=tab;
  const ok=await phantom.tabs.move({id,url,title,container,failed,deferred,excludeFromRestore},action,point).catch(()=>false);
  if (tabs.get(id)!==tab) return;
  tab.moving=false;
  tab.el.classList.remove('moving');
  if (!ok) {
    if (tab.deferred && isDiscordTab(tab) && !lockScreenMode) scheduleDiscordLoad(tab);
    if (!lockScreenMode) showToast('Could not move this tab. Its original window kept it.');
    return;
  }
  closeTab(id,true);
}

$('#ctxMoveWindow').onclick=()=>moveTab(tabs.get(_ctxTabId),'new');
$('#ctxMoveBack').onclick=()=>moveTab(tabs.get(_ctxTabId),'back');
if (hasBridge) phantom.tabs.onReceived(incoming=>{
  closeAllPopovers();
  hideTabContextMenu();
  closeSettings();
  closeInboxPanel();
  createTab({...incoming,incoming,useHome:false});
  if (discordSlots.size) refreshWorkspace();
});

// Capture the pointer without putting addresses on the system drag pasteboard.
let tabDrag=null;
function cancelTabDrag() {
  tabDrag?.tab.el.classList.remove('pulling');
  tabDrag=null;
}
$('#tabBar').addEventListener('pointerdown',e=>{
  if (!hasBridge || e.button!==0 || !e.isPrimary || e.target.closest('.close') ||
      currentProfile?.isolated || lockScreenMode) return;
  const el=e.target.closest('.tab');
  const tab=el && [...tabs.values()].find(t=>t.el===el);
  if (!tab || tab.moving) return;
  tabDrag={tab,pointer:e.pointerId,x:e.clientX,y:e.clientY};
  el.setPointerCapture(e.pointerId);
});
function outsideStrip(e) {
  return e.clientY>78 || e.clientY<0 || e.clientX<0 || e.clientX>=innerWidth;
}
window.addEventListener('pointermove',e=>{
  if (tabDrag?.pointer===e.pointerId) tabDrag.tab.el.classList.toggle('pulling',outsideStrip(e));
});
window.addEventListener('pointerup',e=>{
  if (tabDrag?.pointer!==e.pointerId) return;
  const {tab,x,y}=tabDrag;
  cancelTabDrag();
  if (Math.hypot(e.clientX-x,e.clientY-y)<12 || !outsideStrip(e) || tabs.get(tab.id)!==tab) return;
  moveTab(tab,'drop',{x:Math.round(e.screenX),y:Math.round(e.screenY)});
});
for (const event of ['pointercancel','blur']) window.addEventListener(event,cancelTabDrag);
window.addEventListener('keydown',e=>{if (e.key==='Escape') cancelTabDrag();},true);

$('#ctxCloseTab').addEventListener('click', () => { if (_ctxTabId) closeTab(_ctxTabId); hideTabContextMenu(); });

// ── Tab lifecycle ─────────────────────────────────────────────────────────────
function createTab({ title = 'New Tab', url = '', container = 'default', active = true, useHome = true, deferred = false, incoming = null } = {}) {
  const id = incoming?.id || `tab-${++tabSeq}`;
  const el = document.createElement('div');
  // Apply start page setting for new empty tabs
  if (!url && useHome) {
    const s = loadSettings();
    if (s.startPage === 'custom' && s.customUrl) url = s.customUrl;
  }
  const tab = { id, title, url, container, deferred, el, webview: null, color: 'var(--accent)' };
  if (incoming) Object.assign(tab,{
    excludeFromRestore:incoming.excludeFromRestore,failed:incoming.failed,
    canGoBack:incoming.canGoBack,canGoForward:incoming.canGoForward,loading:incoming.loading
  });
  tabs.set(id, tab);

  el.addEventListener('click', (e) => {
    if (tab.moving) return;
    if (e.target.classList.contains('close')) { closeTab(id); return; }
    activateTab(id);
  });
  el.addEventListener('auxclick', (e) => { if (e.button === 1) { e.preventDefault(); closeTab(id); } });
  el.addEventListener('contextmenu', (e) => { e.preventDefault(); showTabContextMenu(id, e.clientX, e.clientY); });

  $('#tabBar').insertBefore(el, $('.tab-bar-end'));
  renderTab(tab);
  if (active) activateTab(id);
  if (incoming?.live || incoming?.failed) { snapshotTabs(); return tab; }
  if (url && !active && slotFor(tab) && isDiscordTab(tab)) scheduleDiscordLoad(tab);
  else if (url && !deferred) navigateTab(tab, url, active);
  snapshotTabs();
  return tab;
}

function getContentBounds() {
  const el = $('#webviewLayer');
  const r = el.getBoundingClientRect();
  return { x: r.left, y: r.top, width: r.width, height: r.height };
}

function navigateTab(tab, rawUrl, activate = true) {
  const url = normalizeAddress(rawUrl);
  if (!url) return;
  if (!hasBridge) { showToast('Run npm start to browse inside RAM Browser.'); return; }
  clearTimeout(tab.pendingStart);
  tab.pendingStart = null;
  tab.deferred = false;
  tab.failed = false; tab.url = url; tab.title = titleFromUrl(url); tab.loading = true;
  renderTab(tab);
  phantom.tabViews.navigate(tab.id, url, slotFor(tab)?.id || partitionByContainer[tab.container] || partitionByContainer.default);
  if (activate) activateTab(tab.id);
}

function navigateActive(rawUrl) {
  let tab = activeTab();
  if (!tab) tab = createTab({ active: true });
  navigateTab(tab, rawUrl);
}

function activateTab(id) {
  const changed = activeTabId!==id;
  activeTabId = id;
  const tab = activeTab();
  if (!tab) return;
  if (changed) snapshotTabs();
  if (workspace?.badges[id]) phantom.discord.inbox('seen',id);
  if (tab.deferred && tab.url) navigateTab(tab,tab.url,false);
  for (const item of tabs.values()) item.el.classList.toggle('active', item.id === id);
  const browsing = Boolean(tab.url);
  $('#urlInput').value = tab.url || '';
  $('#dashboard').classList.toggle('hidden', browsing);
  tab.el.scrollIntoView({block:'nearest',inline:'nearest'});
  updateToolbarForTab(tab);
  if (!hasBridge) return;
  const bounds = getContentBounds();
  for (const item of tabs.values()) {
    if (!item.url) continue;
    if (item.id === id && !overlayOpen()) phantom.tabViews.show(item.id, bounds);
    else phantom.tabViews.hide(item.id);
  }
}

// Keep WebContentsView bounds in sync when the window is resized
if (hasBridge) {
  new ResizeObserver(() => {
    const tab = activeTab();
    if (tab?.url && !overlayOpen()) phantom.tabViews.show(tab.id, getContentBounds());
  }).observe($('#webviewLayer'));
}

function updateToolbarForTab(tab) {
  $('#discordBell').hidden = tab.container === 'finance' || !tab.url?.startsWith('https://discord.com/');
  const ui = $('#urlInput'); if (ui && document.activeElement !== ui) ui.value = tab.url || '';
  const slot=slotFor(tab);
  const windowName=workspace?.extraNumber ? 'W'+workspace.extraNumber+' · ' : workspace?.divided && workspace.index!=null ? 'W'+(workspace.index+1)+' · ' : '';
  $('#addressContainer').textContent = slot ? windowName+slot.label : (tab.container === 'default' ? '' : tab.container);
  $('#addressContainer').style.color = 'var(--c-'+(slotFor(tab)?.group || tab.container)+')';
  $$('#spaces button').forEach(el=>el.setAttribute('aria-pressed',String(el.dataset.space===tab.container)));
  $('#loadFailure').hidden = !tab.failed;
  $('#errorMessage').textContent = tab.failed || '';
  $('.lock-icon').hidden = !tab.url?.startsWith('https://') || !!tab.loading || !!tab.failed;
  $('#btnBack').disabled = !tab.canGoBack;
  $('#btnForward').disabled = !tab.canGoForward;
  const bb = $('#btnBack'); if (bb) bb.classList.toggle('active', Boolean(tab.canGoBack));
  const bf = $('#btnForward'); if (bf) bf.classList.toggle('active', Boolean(tab.canGoForward));
  $('#urlCapsule')?.classList.toggle('loading', Boolean(tab.loading));
}

function closeTab(id,moved=false) {
  const tab = tabs.get(id);
  if (!tab) return;
  clearTimeout(tab.pendingStart);
  if (!moved && tab.url && hasBridge) phantom.tabViews.close(tab.id);
  tab.el.remove();
  tabs.delete(id);
  if (moved && detachedWindow && !tabs.size) {
    clearTimeout(_snapshotDebounceTimer);
    window.close();
    return;
  }
  if (activeTabId === id) {
    const next = [...tabs.values()].at(-1) || createTab({ active: false });
    activateTab(next.id);
  }
  snapshotTabs();
}

function resetToDashboard() {
  restoreBlocked = false;
  for (const tab of tabs.values()) { if (tab.url && hasBridge) phantom.tabViews.close(tab.id); tab.el?.remove(); }
  tabs.clear(); activeTabId = null;
  createTab({ active:true, useHome:false });
  clearTimeout(_snapshotDebounceTimer);
}

// ── WebContentsView events ────────────────────────────────────────────────────
if (hasBridge) {
  phantom.tabViews.onNavigated(({ tabId, url, canGoBack, canGoForward }) => {
    const tab = tabs.get(tabId); if (!tab) return;
    tab.failed = false; tab.url = url; tab.canGoBack = canGoBack; tab.canGoForward = canGoForward;
    renderTab(tab); if (tabId === activeTabId) updateToolbarForTab(tab); snapshotTabs();
  });
  phantom.tabViews.onTitleUpdated(({ tabId, title }) => {
    const tab = tabs.get(tabId); if (!tab) return;
    tab.title = title || titleFromUrl(tab.url); renderTab(tab);
  });
  phantom.tabViews.onLoadChange(({ tabId, loading, url, title, canGoBack, canGoForward }) => {
    const tab = tabs.get(tabId); if (!tab) return;
    tab.loading = loading; if (url) tab.url = url; if (title) tab.title = title;
    if (canGoBack !== undefined) tab.canGoBack = canGoBack;
    if (canGoForward !== undefined) tab.canGoForward = canGoForward;
    renderTab(tab); if (tabId === activeTabId) updateToolbarForTab(tab);
    if (!loading) snapshotTabs();
  });
  phantom.tabViews.onFailLoad(({ tabId, errorCode, errorDescription, url }) => {
    const tab = tabs.get(tabId); if (!tab) return;
    if (/^https?:/i.test(url)) tab.url = url;
    tab.failed = errorCode === 'vault-locked' ? errorDescription : errorCode === -20
      ? 'RAM blocked this request. Check your privacy filters and proxy settings.'
      : 'Check the address and your connection. ' + (errorDescription || errorCode);
    tab.title = errorCode === 'vault-locked' ? 'Media stopped' : 'Load error';
    tab.loading = false;
    renderTab(tab);
    if (tabId === activeTabId) updateToolbarForTab(tab);
  });
}

// ── Toolbar button handlers ───────────────────────────────────────────────────
$('#tabBarNewBtn').addEventListener('click', () => { createTab({ active: true }); $('#urlInput').focus(); });

$('#urlInput').addEventListener('focus', () => { $('#urlInput').select(); });
$('#urlInput').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { navigateActive(e.currentTarget.value); e.currentTarget.blur(); }
  if (e.key === 'Escape') {
    const t = activeTab();
    e.currentTarget.value = t?.url || '';
    e.currentTarget.blur();
  }
});

$('#searchForm').addEventListener('submit', e => {
  e.preventDefault();
  navigateActive($('#dashboardSearch').value);
  $('#dashboardSearch').value = '';
});

// Status strip → open the shield panel (full wipe/vault/report controls)
$('#dashStatusStrip')?.addEventListener('click', (e) => {
  e.stopPropagation();
  openPopover($('#privacyPanel'));
});

$('#btnBack').addEventListener('click', () => { const t = activeTab(); if (t?.url && hasBridge) phantom.tabViews.goBack(t.id); });
$('#btnForward').addEventListener('click', () => { const t = activeTab(); if (t?.url && hasBridge) phantom.tabViews.goForward(t.id); });
$('#btnReload').addEventListener('click', () => {
  const t = activeTab();
  if (t?.failed) navigateTab(t,t.url);
  else if (t?.url && hasBridge) phantom.tabViews.reload(t.id);
});
$('#retryPage').onclick = () => $('#btnReload').click();
$('#checkNetwork').onclick = () => $('#btnVpn').click();

// Collapse the native traffic-light gutter while in macOS fullscreen
window.phantom?.window?.onFullScreen?.((on) => document.body.classList.toggle('fullscreen', on));


$('#screenshotPanelBtn').addEventListener('click', () => { closeAllPopovers(); takeScreenshot(); });

// ── Panic ─────────────────────────────────────────────────────────────────────
// resetPanicUI: local UI reset only. Runs in EVERY window when main broadcasts
// 'privacy:panic-triggered' after the wipe, so panic from any window clears all.
function resetPanicUI() {
  $('#lockedAlert').hidden = true;
  $('#alertFeedback').textContent = '';
  resetToDashboard();
  $('#settingsView').classList.remove('open');
  $('#urlInput').value = '';
  clearScreenshot();
  for (const id of ['#newProfileOverlay','#unlockHiddenOverlay']) $(id).style.display = 'none';
  $$('input[type="password"],#npPhrase,#uhPhrase,#dashboardSearch,#findInput,#npName').forEach(el=>{el.value='';});
  $('#importResult').textContent = '';
  $('#findBar').classList.remove('open');
  $('#browserToast').classList.remove('show');
  hideTabContextMenu();
  updatePrivacyReport({});
  closeAllPopovers();
  hideFocusBlur();
  const pb = $('#btnPanic'); if (pb) { pb.style.background = ''; pb.style.color = ''; }
  panicClicks = 0;
}

// triggerPanic: fire the main-process wipe. UI reset arrives via the
// broadcast (privacy.onPanic → resetPanicUI) — calling it here too would
// be harmless but redundant; without a bridge (plain-browser dev) reset locally.
function triggerPanic() {
  if (window.phantom?.privacy?.panic) {
    window.phantom.privacy.panic().catch(() => {});
  } else {
    resetPanicUI();
  }
}

$('#btnPanic').addEventListener('click', () => {
  panicClicks++;
  if (panicClicks === 1) {
    $('#btnPanic').style.background = 'rgba(255,69,58,0.16)';
    $('#btnPanic').style.color = 'var(--red)';
    setTimeout(() => { $('#btnPanic').style.background = ''; $('#btnPanic').style.color = ''; panicClicks = 0; }, 1200);
    return;
  }
  panicClicks = 0;
  triggerPanic();
});


// ── Network status ───────────────────────────────────────────────────────────────
function applyNetworkStatus(status) {
  const label = status.blocked ? 'Network blocked' : status.cyberghost ? 'CyberGhost · ' + status.cyberghost : status.configured ? 'Proxy configured' : 'Direct connection';
  $('#statusRoute').textContent = label;
  $('#statusRouteDot').style.background = status.blocked ? 'var(--red)' : status.configured ? 'var(--accent)' : 'var(--text-3)';
  $('#vpnStatusBadge').textContent = label;
  $('#sVpnTest').disabled = status.blocked || !status.configured;
  $('#vpnTestResult').textContent = '';
  $('#engineReset').textContent = status.enforced ? 'Reset VPN' : 'Use direct connection';
  $('#sRequireVpn').checked = status.enforced;
  $('#sRequireVpn').disabled = status.forced;
}

window.phantom?.network?.getStatus?.().then(applyNetworkStatus).catch(() => {});
window.phantom?.network?.onStatus?.(applyNetworkStatus);

window.phantom?.privacy?.onPanic?.(() => resetPanicUI());
window.phantom?.browser?.onNewTabRequest?.((url) => { const t = createTab({ title: titleFromUrl(url), container: activeTab()?.container, active:true, useHome:false }); navigateTab(t, url); });

// ── Menu bar IPC (from main process custom menu) ───────────────────────────
window.phantom?.menu?.onDiscordTabs?.(openDiscordTabs);
window.phantom?.menu?.onNewTab?.(() => { createTab({ active: true }); $('#urlInput')?.focus(); });
window.phantom?.menu?.onCloseTab?.(() => { if (activeTabId) closeTab(activeTabId); });
window.phantom?.menu?.onReload?.(() => { const t = activeTab(); if (t?.url) phantom?.tabViews?.reload?.(t.id); });
window.phantom?.menu?.onBack?.(() => { const t = activeTab(); if (t) phantom?.tabViews?.goBack?.(t.id); });
window.phantom?.menu?.onForward?.(() => { const t = activeTab(); if (t) phantom?.tabViews?.goForward?.(t.id); });
window.phantom?.menu?.onPanic?.(() => triggerPanic());
window.phantom?.menu?.onLock?.(() => { if (!currentProfile?.hasPin) return showToast('Set a PIN in Security first.'); hideAllTabViews(); lockScreenMode = true; preparePinOverlay(currentProfile?.pinLength); $('#pinOverlay').classList.add('show'); });
window.phantom?.menu?.onPrivacy?.(() => { const p = $('#privacyPanel'); if (p.classList.contains('open')) closeAllPopovers(); else openPopover(p); });
window.phantom?.menu?.onScreenshot?.(() => takeScreenshot());
window.phantom?.menu?.onSettings?.(() => openSettings());
window.phantom?.menu?.onFocusUrl?.(() => { const u = $('#urlInput'); if (u) { u.focus(); u.select(); } });
window.phantom?.menu?.onFind?.(() => openFindBar());
window.phantom?.menu?.onZoomIn?.(() => { const t = activeTab(); if (t?.url) window.phantom?.tabViews?.zoomIn?.(t.id); });
window.phantom?.menu?.onZoomOut?.(() => { const t = activeTab(); if (t?.url) window.phantom?.tabViews?.zoomOut?.(t.id); });
window.phantom?.menu?.onZoomReset?.(() => { const t = activeTab(); if (t?.url) window.phantom?.tabViews?.zoomReset?.(t.id); });
function cycleTab(dir) {
  const ids = [...tabs.keys()];
  if (ids.length < 2) return;
  const idx = ids.indexOf(activeTabId);
  const next = ids[(idx + dir + ids.length) % ids.length];
  activateTab(next);
}
window.phantom?.menu?.onNextTab?.(() => cycleTab(1));
window.phantom?.menu?.onPrevTab?.(() => cycleTab(-1));

// ── Find bar ──────────────────────────────────────────────────────────────────
function openFindBar() {
  const bar = $('#findBar'); if (!bar) return;
  bar.classList.add('open');
  const inp = $('#findInput'); if (inp) { inp.focus(); inp.select(); }
  // Resize active tab to make room for the find bar
  const t = activeTab();
  if (t?.url && hasBridge) window.phantom?.tabViews?.show?.(t.id, getContentBounds());
}

function closeFindBar() {
  const bar = $('#findBar'); if (!bar) return;
  bar.classList.remove('open');
  const inp = $('#findInput');
  if (inp) { inp.value = ''; inp.classList.remove('no-match'); }
  $('#findCount').textContent = '';
  const t = activeTab();
  if (t?.url && hasBridge) {
    window.phantom?.tabViews?.stopFind?.(t.id);
    window.phantom?.tabViews?.show?.(t.id, getContentBounds());
  }
}

function runFind(forward = true) {
  const text = $('#findInput')?.value?.trim() || '';
  const t = activeTab();
  if (!t?.url || !hasBridge) return;
  if (!text) { window.phantom?.tabViews?.stopFind?.(t.id); $('#findCount').textContent = ''; return; }
  window.phantom?.tabViews?.find?.(t.id, text, forward);
}

$('#findInput')?.addEventListener('input', () => {
  $('#findInput').classList.remove('no-match');
  runFind(true);
});
$('#findInput')?.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { runFind(!e.shiftKey); e.preventDefault(); }
  if (e.key === 'Escape') { closeFindBar(); }
});
$('#findNext')?.addEventListener('click', () => runFind(true));
$('#findPrev')?.addEventListener('click', () => runFind(false));
$('#findClose')?.addEventListener('click', () => closeFindBar());

window.phantom?.tabViews?.onFindResult?.((data) => {
  const count = $('#findCount');
  const inp = $('#findInput');
  if (!count || !inp) return;
  if (data.matches === 0) {
    count.textContent = 'No results';
    inp.classList.add('no-match');
  } else {
    count.textContent = `${data.activeMatchOrdinal} / ${data.matches}`;
    inp.classList.remove('no-match');
  }
});

// ── Downloads toast ───────────────────────────────────────────────────────────
window.phantom?.downloads?.onStart?.((data) => {
  if (lockScreenMode || $('#pinOverlay').classList.contains('show')) return;
  showToast(`Downloading: ${data.filename}`);
});
window.phantom?.downloads?.onDone?.((data) => {
  if (lockScreenMode || $('#pinOverlay').classList.contains('show')) return;
  if (data.state === 'completed') showToast(`Downloaded: ${data.filename}`);
  else if (data.state === 'cancelled') showToast(`Download cancelled: ${data.filename}`);
  else showToast(`Download failed: ${data.filename}`);
});



// ── Safe screenshot ───────────────────────────────────────────────────────────
let _screenshotDataUrl = null;
let captureGeneration = 0;
function clearScreenshot() {
  captureGeneration++;
  $('#screenshotPreview').style.display = 'none';
  $('#screenshotOverlay').style.display = 'none';
  $('#screenshotOverlay').style.backgroundImage = '';
  $('#screenshotImg').removeAttribute('src');
  _screenshotDataUrl = null;
  _blurBoxes.length = 0;
}
let _screenshotCropRegion = null;
const _blurBoxes = [];

function applyScreenshotRedactions(canvas,ctx,sy,scale) {
  const top = $('.viewport').getBoundingClientRect().top*scale-sy;
  const bottom = $('.statusbar').getBoundingClientRect().top*scale-sy;
  ctx.fillStyle = '#182520';
  ctx.fillRect(0,0,canvas.width,Math.max(0,top));
  ctx.fillRect(0,bottom,canvas.width,canvas.height);
}

async function captureAndShow() {
  try {
    const ticket = captureGeneration;
    const img = new Image();
    await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = _screenshotDataUrl; });
    if (ticket !== captureGeneration) return;
    const dpr = img.naturalWidth / window.innerWidth;
    const r = _screenshotCropRegion;
    const sx = r ? r.x * dpr : 0, sy = r ? r.y * dpr : 0;
    const sw = r ? r.w * dpr : img.naturalWidth, sh = r ? r.h * dpr : img.naturalHeight;
    const canvas = document.createElement('canvas');
    canvas.width = sw; canvas.height = sh;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);
    $('#screenshotOverlay').style.backgroundImage = '';
    _screenshotDataUrl = canvas.toDataURL('image/png');
    _blurBoxes.length = 0;
    $('#screenshotImg').src = _screenshotDataUrl;
    $('#screenshotPreview').style.display = 'flex';
    $('#screenshotImg').onload = () => _renderBlurBoxes();
  } catch (err) { showToast('Screenshot error: ' + err.message); }
}

function _renderBlurBoxes() {
  const canvas = $('#blurOverlayCanvas'), img = $('#screenshotImg');
  if (!canvas || !img) return;
  canvas.width = img.offsetWidth; canvas.height = img.offsetHeight;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const sx = canvas.width / (img.naturalWidth || canvas.width);
  const sy = canvas.height / (img.naturalHeight || canvas.height);
  for (const box of _blurBoxes) {
    ctx.fillStyle = 'rgba(30,30,30,0.6)';
    ctx.fillRect(box.x * sx, box.y * sy, box.w * sx, box.h * sy);
    ctx.strokeStyle = 'var(--accent)'; ctx.lineWidth = 1.5;
    ctx.strokeRect(box.x * sx + 0.5, box.y * sy + 0.5, box.w * sx - 1, box.h * sy - 1);
  }
}

(function initBlurDraw() {
  const canvas = $('#blurOverlayCanvas');
  if (!canvas) return;
  let drag = false, sx = 0, sy = 0;
  canvas.addEventListener('mousedown', (e) => { drag = true; sx = e.offsetX; sy = e.offsetY; e.preventDefault(); });
  canvas.addEventListener('mousemove', (e) => {
    if (!drag) return;
    _renderBlurBoxes();
    const ctx = canvas.getContext('2d');
    const x = Math.min(e.offsetX, sx), y = Math.min(e.offsetY, sy);
    ctx.strokeStyle = 'rgba(167,139,250,0.8)'; ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 3]); ctx.strokeRect(x, y, Math.abs(e.offsetX - sx), Math.abs(e.offsetY - sy)); ctx.setLineDash([]);
  });
  canvas.addEventListener('mouseup', (e) => {
    if (!drag) return; drag = false;
    const img = $('#screenshotImg'); if (!img) return;
    const w = Math.abs(e.offsetX - sx), h = Math.abs(e.offsetY - sy);
    if (w > 8 && h > 8) {
      _blurBoxes.push({ x: Math.min(e.offsetX, sx) * (img.naturalWidth / canvas.width), y: Math.min(e.offsetY, sy) * (img.naturalHeight / canvas.height), w: w * (img.naturalWidth / canvas.width), h: h * (img.naturalHeight / canvas.height) });
    }
    _renderBlurBoxes();
  });
})();

function applyBlurBoxesToImage() {
  if (!_screenshotDataUrl || !_blurBoxes.length) return;
  const img = $('#screenshotImg');
  if (!img.complete || !img.naturalWidth) return false;
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(img, 0, 0);
  ctx.fillStyle = '#182520';
  for (const box of _blurBoxes) {
    ctx.fillRect(Math.floor(box.x), Math.floor(box.y), Math.ceil(box.w)+1, Math.ceil(box.h)+1);
  }
  _screenshotDataUrl = canvas.toDataURL('image/png');
  img.src = _screenshotDataUrl;
  _blurBoxes.length = 0;
  _renderBlurBoxes();
  return true;
}

$('#screenshotApplyBlurBtn')?.addEventListener('click', applyBlurBoxesToImage);
$('#screenshotClearBlurBtn')?.addEventListener('click', () => { _blurBoxes.length = 0; _renderBlurBoxes(); });

(function initScreenshotOverlay() {
  const overlay = $('#screenshotOverlay'), selBox = $('#screenshotSelection');
  if (!overlay || !selBox) return;
  let drag = false, ox = 0, oy = 0;
  overlay.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return; drag = true; ox = e.clientX; oy = e.clientY;
    selBox.style.display = 'block'; selBox.style.left = ox + 'px'; selBox.style.top = oy + 'px'; selBox.style.width = '0'; selBox.style.height = '0';
    e.preventDefault();
  });
  overlay.addEventListener('mousemove', (e) => {
    if (!drag) return;
    selBox.style.left = Math.min(e.clientX, ox) + 'px'; selBox.style.top = Math.min(e.clientY, oy) + 'px';
    selBox.style.width = Math.abs(e.clientX - ox) + 'px'; selBox.style.height = Math.abs(e.clientY - oy) + 'px';
  });
  overlay.addEventListener('mouseup', async (e) => {
    if (!drag) return; drag = false;
    const w = Math.abs(e.clientX - ox), h = Math.abs(e.clientY - oy);
    overlay.style.display = 'none'; selBox.style.display = 'none';
    _screenshotCropRegion = (w > 10 && h > 10) ? { x: Math.min(e.clientX, ox), y: Math.min(e.clientY, oy), w, h } : null;
    await captureAndShow();
  });
  document.addEventListener('keydown', (e) => {
    if (overlay.style.display !== 'flex') return;
    if (e.key === 'Escape') { drag = false; clearScreenshot(); selBox.style.display = 'none'; }
    else if (e.key === 'Enter') { e.preventDefault(); drag = false; overlay.style.display = 'none'; selBox.style.display = 'none'; _screenshotCropRegion = null; captureAndShow(); }
  });
})();

async function takeScreenshot() {
  if (!hasBridge || lockScreenMode || $('#settingsView').classList.contains('open')) return;
  clearScreenshot();
  const ticket = captureGeneration;
  _screenshotCropRegion = null;
  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  const captured = await phantom.security.captureScreen().catch(() => null);
  if (ticket !== captureGeneration) return;
  if (!captured?.dataUrl) return showToast('Capture failed.');
  const img = new Image();
  img.src = captured.dataUrl;
  await img.decode();
  if (ticket !== captureGeneration) return;
  const { width, height, bounds } = captured;
  const scale = img.naturalWidth / (bounds?.width || width);
  const frame = document.createElement('canvas');
  frame.width = width * scale;
  frame.height = height * scale;
  const ctx = frame.getContext('2d');
  ctx.drawImage(img, (bounds?.x || 0)*scale, (bounds?.y || 0)*scale);
  applyScreenshotRedactions(frame, ctx, 0, scale);
  _screenshotDataUrl = frame.toDataURL('image/png');
  const overlay = $('#screenshotOverlay');
  overlay.style.backgroundImage = 'linear-gradient(#0004,#0004), url(' + _screenshotDataUrl + ')';
  overlay.style.backgroundSize = '100% 100%';
  overlay.style.display = 'flex';
}

$('#screenshotSaveBtn')?.addEventListener('click', async () => {
  if (!_screenshotDataUrl || (_blurBoxes.length && !applyBlurBoxesToImage())) return;
  const r = await window.phantom.security.saveScreenshot(_screenshotDataUrl);
  showToast(r?.ok ? 'Screenshot saved.' : 'Save cancelled.');
  clearScreenshot();
});
$('#screenshotCopyBtn')?.addEventListener('click', async () => {
  if (!_screenshotDataUrl || (_blurBoxes.length && !applyBlurBoxesToImage())) return;
  try {
    const blob = await (await fetch(_screenshotDataUrl)).blob();
    await navigator.clipboard.write([new ClipboardItem({ [blob.type]: blob })]);
    showToast('Screenshot copied to clipboard.');
  } catch { showToast('Could not copy to clipboard.'); }
  clearScreenshot();
});
$('#screenshotCancelBtn')?.addEventListener('click', clearScreenshot);
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && $('#screenshotPreview').style.display === 'flex') clearScreenshot();
});

document.addEventListener('keydown', (e) => {
  const cmd = e.ctrlKey || e.metaKey;

  // Screenshot
  if (cmd && e.shiftKey && e.key === 'S') {
    if ($('#screenshotOverlay')?.style.display === 'flex') return;
    e.preventDefault(); takeScreenshot();
  }

  // Settings
  if (cmd && e.key === ',') { e.preventDefault(); const sv = $('#settingsView'); if (sv?.classList.contains('open')) closeSettings(); else openSettings(); }
  if (e.key === 'Escape' && $('#settingsView')?.classList.contains('open')) { closeSettings(); }

  // Cmd+L — focus URL bar
  if (cmd && e.key === 'l') { e.preventDefault(); const u = $('#urlInput'); if (u) { u.focus(); u.select(); } }

  // Cmd+F — open find bar
  if (cmd && e.key === 'f') {
    // Only intercept when not typing in an input inside settings/panel
    if (document.activeElement?.closest?.('#settingsView, .popover, .glass-popover')) return;
    e.preventDefault(); openFindBar();
  }

  // Cmd+1-9 — switch to tab by index
  if (cmd && !e.shiftKey && !e.altKey && e.key >= '1' && e.key <= '9') {
    const tabEls = $$('.tab');
    const idx = parseInt(e.key) - 1;
    if (idx < tabEls.length) { e.preventDefault(); tabEls[idx].click(); }
  }

  // Cmd+Option+Left/Right — previous/next tab
  if (cmd && e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
    e.preventDefault();
    const tabEls = [...$$('.tab')];
    const cur = tabEls.findIndex((t) => t.classList.contains('active'));
    if (cur === -1) return;
    const next = e.key === 'ArrowRight' ? (cur + 1) % tabEls.length : (cur - 1 + tabEls.length) % tabEls.length;
    tabEls[next]?.click();
  }

  // Zoom shortcuts — only when a URL tab is active
  if (cmd && !e.shiftKey && !e.altKey && hasBridge) {
    const t = activeTab();
    if (t?.url) {
      if (e.key === '=' || e.key === '+') { e.preventDefault(); window.phantom?.tabViews?.zoomIn?.(t.id); }
      if (e.key === '-') { e.preventDefault(); window.phantom?.tabViews?.zoomOut?.(t.id); }
      if (e.key === '0') { e.preventDefault(); window.phantom?.tabViews?.zoomReset?.(t.id); }
    }
  }
});

// ── Dashboard widget customise ────────────────────────────────────────────────
const WIDGET_MAP = {
  wStatusStrip: '[data-widget="status-strip"]'
};
let _widgetPrefs = {};

function applyWidgetVisibility(prefs) {
  for (const [key, sel] of Object.entries(WIDGET_MAP)) {
    const el = document.querySelector(sel); if (el) el.dataset.widgetHidden = prefs[key] === false ? 'true' : 'false';
    const cb = document.getElementById(key); if (cb) cb.checked = prefs[key] !== false;
  }
}
function saveWidgetPrefs() {
  if (!hasBridge || !currentProfile?.uuid) return;
  window.phantom.profiles.update(currentProfile.uuid, { dashboardWidgets: _widgetPrefs }).catch(() => {});
}
async function loadWidgetPrefs() {
  if (!hasBridge || !currentProfile?.uuid) return;
  const uuid=currentProfile.uuid;
  try {
    const prefs = await window.phantom.profiles.getPrefs(uuid);
    if (uuid!==currentProfile?.uuid || lockScreenMode) return;
    _widgetPrefs = prefs?.dashboardWidgets || {};
    applyWidgetVisibility(_widgetPrefs);
  } catch {}
}
for (const key of Object.keys(WIDGET_MAP)) {
  document.getElementById(key)?.addEventListener('change', (e) => { _widgetPrefs[key] = e.target.checked; applyWidgetVisibility(_widgetPrefs); saveWidgetPrefs(); });
}

// ── Init ──────────────────────────────────────────────────────────────────────
// ── Settings ──────────────────────────────────────────────────────────────────
const SETTINGS_KEY = 'ram:settings';

function loadSettings() {
  try { return JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}'); } catch { return {}; }
}
function saveSettings(patch) {
  const s = { ...loadSettings(), ...patch };
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
  return s;
}

// ── Theme ─────────────────────────────────────────────────────────────────────
const _systemLightMq = window.matchMedia('(prefers-color-scheme: light)');
function applyTheme(theme) {
  const light = theme === 'light' || ((theme || 'system') === 'system' && _systemLightMq.matches);
  document.body.classList.toggle('theme-light', light);
}
// Follow OS appearance changes while in System mode
_systemLightMq.addEventListener('change', () => {
  if ((loadSettings().theme || 'system') === 'system') applyTheme('system');
});

function openSettings() {
  // Hide all native WebContentsViews — they sit above HTML and ignore z-index
  if (hasBridge) {
    for (const tab of tabs.values()) {
      if (tab.url) window.phantom?.tabViews?.hide?.(tab.id);
    }
  }
  $('#settingsView').classList.add('open');
  if (hasBridge) refreshAlerts();
  applySettingsToUI();
}
function closeSettings() {
  // The shell's overlay observer restores the native view. Reactivating
  // the same tab later would overwrite any address the user just typed.
  $('#settingsView').classList.remove('open');
}

function applySettingsToUI() {
  const s = loadSettings();
  const set = (id, val, prop = 'checked') => { const el = $(id); if (el) el[prop] = val; };

  // General
  set('#sPanicVisible',   s.panicVisible  !== false);
  set('#sTheme',          s.theme         || 'system', 'value');
  set('#sSearchEngine',   s.searchEngine  || 'ddg', 'value');
  set('#sStartPage',      s.startPage     || 'dashboard', 'value');
  set('#sCustomUrl',     s.customUrl     || '', 'value');
  set('#sRestoreTabs',   s.restoreTabs   !== false);
  const cur = s.startPage || 'dashboard';
  const urlRow = $('#sCustomUrlRow'); if (urlRow) urlRow.style.display = cur === 'custom' ? '' : 'none';

  // Security
  if (hasBridge) phantom.pin.limit().then(n => set('#sPinAttempts', String(n), 'value'));
  set('#sAutoLock',          s.autoLock !== false);
  set('#sBlurDelay',         s.blurDelay       != null ? String(s.blurDelay)       : '300',      'value');
  set('#sBlackoutTimeout',   s.blackoutTimeout != null ? String(s.blackoutTimeout) : '120',      'value');
  set('#sScreenProtect',     s.screenProtect !== false);

  // Privacy
  refreshStorage();
  set('#sReportReset',     s.reportReset !== false);
  set('#sTrackerBlock',    s.trackerBlock !== false);
  set('#sHttpsOnly',       s.httpsOnly !== false);
  set('#sLinkSanitiser',   s.linkSanitiser !== false);
  set('#sRedirectBlock',   s.redirectBlock !== false);

  // VPN
  set('#sTorEnabled',    s.torEnabled === true);
  window.phantom?.network.getStatus().then(applyNetworkStatus);


  // Vault
  set('#sVaultDefault',  s.vaultDefault  || 'locked', 'value');
  set('#sVaultDuration', String(s.vaultDuration || 300), 'value');

  // Apply live effects
  applyLiveSettings(s);
}

function applyLiveSettings(s) {
  // Theme
  applyTheme(s.theme || 'system');
  // Blank start page hides dashboard content
  document.body.classList.toggle('blank-start', s.startPage === 'blank');
  // Panic button visibility
  const pb = $('#btnPanic'); if (pb) pb.style.display = s.panicVisible === false ? 'none' : '';
  refreshSearch();
  // PIN panic threshold

  // A newly detached window inherits the current profile policy.
  if (hasBridge && !(detachedWindow && awaitingStartup)) {
    window.phantom?.settings?.setWipeOnQuit?.(!!s.wipeOnQuit);
    window.phantom?.settings?.setRequireVpn?.(s.requireVpn === true);
    window.phantom?.settings?.setTrackerBlock?.(s.trackerBlock !== false);
    window.phantom?.settings?.setHttpsOnly?.(s.httpsOnly !== false);
    window.phantom?.settings?.setLinkSanitiser?.(s.linkSanitiser !== false);
    window.phantom?.settings?.setRedirectBlock?.(s.redirectBlock !== false);
    window.phantom?.settings?.setAutoLock?.(s.autoLock !== false);
    window.phantom?.settings?.setReportReset?.(s.reportReset !== false);
  }
}

async function initSettings() {
  // Nav switching
  $$('.settings-nav-item').forEach((item) => {
    item.addEventListener('click', () => {
      $$('.settings-nav-item').forEach((i) => i.classList.remove('active'));
      $$('.settings-section').forEach((s) => s.classList.remove('active'));
      item.classList.add('active');
      const sec = $(`#s-${item.dataset.section}`);
      if (sec) sec.classList.add('active');
    });
  });

  // Open button (toolbar gear icon)
  $('#btnSettings')?.addEventListener('click', () => openSettings());

  $('#settingsBack').addEventListener('click', closeSettings);
  $('#settingsClose')?.addEventListener('click', closeSettings);

  // ── General ──
  $('#sPanicVisible')?.addEventListener('change', (e) => { saveSettings({ panicVisible: e.target.checked }); applyLiveSettings(loadSettings()); });
  $('#sTheme')?.addEventListener('change', (e) => { saveSettings({ theme: e.target.value }); applyTheme(e.target.value); });
  $('#sSearchEngine')?.addEventListener('change', (e) => { saveSettings({ searchEngine: e.target.value }); refreshSearch(); });
  $('#sStartPage')?.addEventListener('change', (e) => {
    saveSettings({ startPage: e.target.value });
    const r = $('#sCustomUrlRow'); if (r) r.style.display = e.target.value === 'custom' ? '' : 'none';
    document.body.classList.toggle('blank-start', e.target.value === 'blank');
  });
  $('#sCustomUrl')?.addEventListener('change', (e) => saveSettings({ customUrl: e.target.value }));
  $('#sRestoreTabs')?.addEventListener('change', (e) => {
    saveSettings({restoreTabs:e.target.checked});
    if (!e.target.checked) restoreBlocked = false;
    _doSnapshotTabs();
  });

  // ── Security ──
  if (hasBridge && !detachedWindow) await phantom.pin.setLimit(Number(loadSettings().pinAttempts) || 5, true);
  $('#sPinAttempts')?.addEventListener('change', async (e) => {
    const input = e.target;
    try { input.value = await phantom.pin.setLimit(Number(input.value)); }
    catch { input.value = await phantom.pin.limit(); showToast('Could not save PIN limit.'); }
  });
  $('#sAutoLock')?.addEventListener('change', (e) => {
    saveSettings({ autoLock: e.target.checked });
    window.phantom?.settings?.setAutoLock?.(e.target.checked);
  });
  $('#sBlurDelay')?.addEventListener('change', (e) => saveSettings({ blurDelay: e.target.value }));
  $('#sBlackoutTimeout')?.addEventListener('change', (e) => saveSettings({ blackoutTimeout: e.target.value }));
  $('#sScreenProtect')?.addEventListener('change', (e) => {
    saveSettings({ screenProtect: e.target.checked });
    window.phantom?.security?.setContentProtection?.(e.target.checked);
  });

  // PIN change
  $('#sPinSaveBtn')?.addEventListener('click', async () => {
    const cur = $('#sPinCurrent')?.value;
    const nw  = $('#sPinNew')?.value;
    const cf  = $('#sPinConfirm')?.value;
    if (!nw) return showToast('Enter a new PIN.');
    if (nw !== cf)   return showToast('New PINs do not match.');
    if (!/^\d{4,6}$/.test(nw)) return showToast('PIN must be 4–6 digits.');
    if (!hasBridge)  return showToast('Run npm start to save PIN.');
    try {
      if (currentProfile?.hasPin && !cur) return showToast('Enter your current PIN to change it.');
      const r = await window.phantom.pin.set(currentProfile?.uuid, nw, cur);
      if (r && r.ok === false) return showToast(r.error || 'Could not set PIN.');
      // Keep local state in sync so the lock overlay sizes correctly
      if (currentProfile) { currentProfile.hasPin = true; currentProfile.pinLength = nw.length; }
      ['#sPinCurrent','#sPinNew','#sPinConfirm'].forEach((id) => { const el = $(id); if (el) el.value = ''; });
      if (r?.tabsFailed) {
        restoreBlocked = true;
        showToast('PIN updated, but saved tabs could not be updated. Tab saving is paused. Check disk access.',12000);
      } else showToast('PIN updated successfully.');
    } catch (err) { showToast(err.message); }
  });

  // Decoy PIN change
  $('#sDecoyPinSaveBtn')?.addEventListener('click', async () => {
    const cur = $('#sDecoyPinCurrent')?.value;
    const nw  = $('#sDecoyPinNew')?.value;
    const cf  = $('#sDecoyPinConfirm')?.value;
    if (!cur || !nw) return showToast('Enter current PIN and new decoy PIN.');
    if (nw !== cf)   return showToast('Decoy PINs do not match.');
    if (!/^\d{4,6}$/.test(nw)) return showToast('Decoy PIN must be 4–6 digits.');
    if (currentProfile?.pinLength && nw.length !== currentProfile.pinLength) {
      return showToast(`Decoy PIN must match your real PIN length (${currentProfile.pinLength} digits).`);
    }
    if (!hasBridge)  return showToast('Run npm start to save PIN.');
    try {
      const r = await window.phantom.pin.setDecoy(currentProfile?.uuid, nw, cur);
      if (r && r.ok === false) return showToast(r.error || 'Could not set decoy PIN.');
      ['#sDecoyPinCurrent','#sDecoyPinNew','#sDecoyPinConfirm'].forEach((id) => { const el = $(id); if (el) el.value = ''; });
      showToast('Decoy PIN updated successfully.');
    } catch (err) { showToast(err.message); }
  });

  // ── Privacy ──
  $('#sWipeOnQuit').onchange = async e => {
    const value = e.target.checked;
    try {
      if (storageState.remember) {
        if (!(await phantom.storage.wipeOnQuit(value)).ok) showToast('Could not update Wipe on Quit.');
      } else {
        saveSettings({wipeOnQuit:value});
        phantom.settings.setWipeOnQuit(value);
      }
    } catch { showToast('Could not update Wipe on Quit.'); }
    finally { await refreshStorage(); }
  };
  $('#sReportReset')?.addEventListener('change', (e) => {
    saveSettings({ reportReset: e.target.checked });
    window.phantom?.settings?.setReportReset?.(e.target.checked);
  });
  $('#sTrackerBlock')?.addEventListener('change', (e) => {
    saveSettings({ trackerBlock: e.target.checked });
    window.phantom?.settings?.setTrackerBlock?.(e.target.checked);
  });
  $('#sHttpsOnly')?.addEventListener('change', (e) => {
    saveSettings({ httpsOnly: e.target.checked });
    window.phantom?.settings?.setHttpsOnly?.(e.target.checked);
  });
  $('#sLinkSanitiser')?.addEventListener('change', (e) => {
    saveSettings({ linkSanitiser: e.target.checked });
    window.phantom?.settings?.setLinkSanitiser?.(e.target.checked);
  });
  $('#sRedirectBlock')?.addEventListener('change', (e) => {
    saveSettings({ redirectBlock: e.target.checked });
    window.phantom?.settings?.setRedirectBlock?.(e.target.checked);
  });
  $('#sWipeNowBtn')?.addEventListener('click', async () => {
    try { await window.phantom?.wipe?.triggerNow?.(); showToast('Session wiped.'); } catch (err) { showToast(err?.message || 'Wipe failed.'); }
  });

  // ── VPN ──
  $('#sTorEnabled')?.addEventListener('change', async (e) => {
    saveSettings({ torEnabled: e.target.checked });
    if (e.target.checked) {
      const r = await window.phantom?.network?.enableTor?.().catch(() => ({ ok: false }));
      showToast(r?.ok ? 'Local SOCKS5 proxy configured.' : 'Tor listener unavailable. RAM tabs are blocked. Turn Tor off to resume.',5000);
    } else {
      await window.phantom?.network?.disableTor?.().catch(() => {});
      showToast('Tor routing disabled.');
    }
  });
  $('#sRequireVpn')?.addEventListener('change', (e) => {
    saveSettings({ requireVpn: e.target.checked });
    window.phantom?.settings?.setRequireVpn?.(e.target.checked);
  });


  // Load current proxy URL into input when settings opens
  window.phantom?.network?.getProxy?.().then(({ url }) => {
    if (url && $('#sProxyUrl')) $('#sProxyUrl').value = url;
  }).catch(() => {});

  $('#sVpnConnect')?.addEventListener('click', async () => {
    if (!hasBridge) { showToast('Run npm start to use VPN.'); return; }
    const url = $('#sProxyUrl')?.value?.trim();
    if (!url) { showToast('Enter a proxy URL.'); return; }
    const btn = $('#sVpnConnect');
    btn.textContent = 'Connecting…'; btn.disabled = true;
    try {
      const r = await window.phantom.network.setProxy(url);
      if (r.ok) {
        saveSettings({torEnabled:false}); $('#sTorEnabled').checked=false; showToast('Proxy configured. Test it before browsing.');
        const s = await window.phantom.network.getStatus();
        applyNetworkStatus(s);
      } else { showToast('Failed: ' + r.error); }
    } catch (err) { showToast(err.message); }
    btn.textContent = 'Apply'; btn.disabled = false;
  });

  $('#sVpnDisconnect')?.addEventListener('click', async () => {
    if (!hasBridge) return;
    const response = await window.phantom.network.disconnect().catch(() => null);
    if (!response?.ok) return showToast('Route change failed.');
    saveSettings({torEnabled:false}); $('#sTorEnabled').checked=false;
    if ($('#sProxyUrl')) $('#sProxyUrl').value = '';
    if ($('#vpnTestResult')) $('#vpnTestResult').textContent = '';
    showToast('Proxy disconnected.');
    const s = await window.phantom.network.getStatus().catch(() => ({}));
    if (s) applyNetworkStatus(s);
  });

  $('#sVpnTest')?.addEventListener('click', async () => {
    if (!hasBridge) { showToast('Run npm start to test VPN.'); return; }
    const el = $('#vpnTestResult');
    if (el) el.textContent = 'Testing…';
    try {
      const r = await window.phantom.network.test();
      if (el.textContent !== 'Testing…') return;
      if (r.ok) {
        const parts = [`✓ ${r.latencyMs}ms`];
        if (r.ip)   parts.push(`IP: ${r.ip}`);
        if (r.colo) parts.push(`DC: ${r.colo}`);
        if (r.loc)  parts.push(r.loc);
        if (el) { el.textContent = parts.join(' · '); el.style.color = 'var(--green)'; }
      } else {
        if (el) { el.textContent = `✗ ${r.error}`; el.style.color = 'var(--red)'; }
      }
    } catch (err) {
      if (el) { el.textContent = `✗ ${err.message}`; el.style.color = 'var(--red)'; }
    }
  });

  // ── Vault ──
  $('#sVaultDefault')?.addEventListener('change', (e) => {
    saveSettings({ vaultDefault: e.target.value });
    window.phantom?.vault?.setMode?.(e.target.value);
  });
  $('#sVaultDuration')?.addEventListener('change', (e) => saveSettings({ vaultDuration: Number(e.target.value) }));

  // ── Containers ──
  $$('[data-wipe-container]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const c = btn.dataset.wipeContainer;
      const result = await window.phantom?.wipe.container(c);
      if (!result?.ok) return showToast('Container wipe failed.');
      showToast(`${c.charAt(0).toUpperCase() + c.slice(1)} container wiped.`);
    });
  });

  // ── About ──
  $('#sResetAllBtn')?.addEventListener('click', async () => {
    if (loadSettings().torEnabled) await phantom.network.disableTor();
    if (!storageState?.remember) await phantom.wipe.setInterval(24);
    await phantom.vault.setMode('locked');
    await phantom.security.setContentProtection(true);
    await phantom.pin.setLimit(5);
    await phantom.engine.reconnect(false);
    await phantom.updates.set(false);
    if ((await phantom.privateAlerts.get()).writable) await phantom.privateAlerts.set({enabled:false,locked:false,reset:true});
    localStorage.removeItem(SETTINGS_KEY);
    applySettingsToUI();
    showToast('All settings reset to defaults.');
  });

  // Apply saved settings on load
  applyLiveSettings(loadSettings());

  // Boot-only reconciliation. NOT in applyLiveSettings — that also runs every
  // time the settings view opens, and re-pushing these would clobber live
  // state (e.g. re-lock a vault the user unlocked for the session).
  if (detachedWindow) {
    const {mode,expiresAt}=await phantom.vault.getMode();
    applyVaultIndicator(mode,expiresAt);
  } else if (hasBridge) {
    const s0 = loadSettings();
    // Default Vault State — "Applied when RAM Browser launches"
    const vMode = s0.vaultDefault || 'locked';
    const vDuration = vMode === 'timed' ? (Number(s0.vaultDuration) || 300) * 1000 : undefined;
    window.phantom?.vault?.setMode?.(vMode, vDuration)?.catch?.(() => {});
    // Tor honesty: never show the toggle ON while traffic is not routed
    if (s0.torEnabled) {
      const r = await window.phantom.network.enableTor().catch(()=>null);
      if (!r?.ok) showToast('Tor listener unavailable. RAM tabs are blocked.',6000);
    }
  }
}

let awaitingStartup = true;
async function startBrowsing() {
  await loadWidgetPrefs();
  await restoreTabs();
  awaitingStartup = false;
  if (!tabs.size) createTab();
  if (hasBridge) { phantom.tabs.ready(); await openTelegramSetup(); }
}

(async () => {
  let launch;
  if (hasBridge) {
    launch=await phantom.tabs.moveWindow();
    detachedWindow=launch.detached;
    for (const slot of await phantom.tabs.discordSlots()) discordSlots.set(slot.id,slot);
    if (discordSlots.size) {
      await initInbox();
      document.body.classList.add('discord-workspace');
      $('#ctxWipeContainer').textContent = 'Wipe this session';
    }
  }
  initShell();
  if (hasBridge) initTelegram();
  initSecurity();
  initGhostMode();
  await initSettings();
  await loadProfiles();
  initWipe();
  if (launch?.incoming) {
    await loadWidgetPrefs();
    awaitingStartup=false;
    phantom.tabs.ready();
  } else if (lockScreenMode || launch?.locked || (currentProfile?.hasPin && !workspace && !detachedWindow)) {
    lockScreenMode = true;
    preparePinOverlay(currentProfile.pinLength);
    $('#pinOverlay').classList.add('show');
  } else await startBrowsing();
})();
