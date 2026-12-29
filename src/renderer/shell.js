'use strict';

function refreshSearch() {
  const key = loadSettings().searchEngine || 'ddg';
  const engine = $('#sSearchEngine option[value="'+key+'"]')?.textContent || 'DuckDuckGo';
  $('#dashboardSearch').placeholder = 'Search ' + engine + ' or enter an address';
}

// Native page views are drawn above HTML. Watch all modal boundaries so a
// resize or a focus event cannot put the page over a permission or PIN prompt.
const overlays = ['inboxShade','loadFailure','settingsView','privacyPanel','tabContextMenu','focusBlurOverlay','pinOverlay',
  'newProfileOverlay','unlockHiddenOverlay','screenshotPreview','screenshotOverlay'];
function overlayOpen() {
  return overlays.some(id => document.getElementById(id)?.getClientRects().length);
}

function paintAlert(card, art) {
  if (!card.firstElementChild) card.append($('#alertPrintTemplate').content.cloneNode(true));
  card.dataset.art = art;
  card.querySelector('.alert-illustration').src = 'src/assets/alerts/' + art + '.png';
}

function clearPrivateBanner() {
  const banner = $('#privateBanner');
  banner.hidden = true;
  banner.replaceChildren();
}

let alertOwner = null;
function renderPower(state) {
  const status=$('#powerStatus');
  if (!state) {status.textContent='';return;}
  const notes={
    off:'Off. Your Mac follows its usual sleep settings.',
    tabs:'Waiting for an open Discord tab with alerts enabled.',
    locked:'Paused while locked.',sleep:'Paused during system sleep.',
    battery:'Paused on battery. Connect power to resume.',
    unknown:'Waiting for a battery reading. Connect power to activate.',
    low:'Paused at 20% battery or below. Connect power to resume.',
    error:'Could not prevent automatic sleep.',
    blocked:'Mac awake. RAM’s network route is blocked.',
    offline:'Mac awake. Waiting for a network connection.',
    active:'Active. The display can turn off while Discord stays open.'
  };
  const enabled=$('#powerMode').value!=='off';
  status.dataset.active=String(state.reason==='active');
  status.textContent=[notes[state.reason],
    $('#powerMode').value==='always' && 'Uses more battery. Pauses at 20%.',
    enabled && !$('#discordLocked').checked && 'Enable locked alerts above to continue behind the PIN.',
    state.failed && 'Mac display monitoring unavailable.'].filter(Boolean).join(' ');
}
function renderAlertSettings(state) {
  const tone = $('#alertTone');
  const options = $('#artOptions');
  const label = id => id[0].toUpperCase() + id.slice(1);
  if (!options.childElementCount) {
    for (const art of state.artworks) {
      const tile = document.createElement('label');
      const input = document.createElement('input');
      input.type = 'radio';
      input.name = 'alertArt';
      input.value = art;
      const image = document.createElement('img');
      image.src = 'src/assets/alerts/' + art + '.png';
      image.alt = '';
      tile.append(input, image, label(art));
      options.append(tile);
    }
    for (const id of state.tones) tone.add(new Option(label(id),id));
  }
  if (alertOwner !== state.owner) $('#alertFeedback').textContent = '';
  alertOwner = state.owner;
  $('#alertOwner').textContent = state.writable && currentProfile?.uuid === state.owner ? currentProfile.name : 'this profile';
  tone.value = state.tone;
  for (const radio of options.querySelectorAll('input')) radio.checked = radio.value === state.art;
  paintAlert($('#alertPreview'),state.art);
  $('#desktopStyleRow').hidden = !state.canIllustrate;
  $('#illustratedAlerts').checked = state.illustrated;
  $('#illustratedAlerts').disabled = !state.writable;
  $('#discordAlerts').checked = state.enabled;
  $('#toneForSilent').checked = state.toneForSilent;
  $('#toneForSilent').disabled = !state.writable || !state.enabled;
  $('#previewAlerts').checked = state.previews;
  $('#previewAlerts').disabled = !state.writable || !state.enabled;
  const bell = $('#discordBell');
  bell.dataset.enabled = String(state.enabled);
  bell.querySelector('span').textContent = state.enabled ? 'Alerts on' : 'Alerts off';
  bell.title = 'Discord notifications · ' + bell.querySelector('span').textContent;
  bell.setAttribute('aria-label',bell.title);
  $('#discordStatus').textContent = !state.writable ? 'Unlock a regular profile to manage alerts.' :
    !state.enabled ? 'Alerts are off for this profile.' :
    state.connected ? 'Alerts are on for the open Discord tab.' : 'Alerts are on. Open Discord and sign in to receive them.';
  $('#discordStatus').classList.toggle('connected',state.connected);
  $('#discordLocked').checked = state.locked;
  $('#powerGroup').hidden=!state.power;
  $('#powerMode').value=state.powerMode;
  $('#powerMode').disabled=!state.writable || !state.enabled;
  renderPower(state.power);
  $('#artPicker').disabled = tone.disabled = $('#discordAlerts').disabled = $('#testPrivateAlert').disabled = !state.writable;
  $('#discordLocked').disabled = !state.writable || !state.enabled;
}

async function refreshAlerts() {
  renderAlertSettings(await phantom.privateAlerts.get());
}

function initAlerts() {
  const feedback = $('#alertFeedback');
  const failed = 'Could not show a desktop alert. Check notification permissions for RAM Browser.';
  const change = async event => {
    const enabled = $('#discordAlerts').checked;
    const locked = enabled && $('#discordLocked').checked;
    const art = $('#artOptions input:checked').value;
    const tone = $('#alertTone').value;
    const owner = alertOwner;
    const illustrated = $('#illustratedAlerts').checked;
    const previews = $('#previewAlerts').checked;
    const toneForSilent = $('#toneForSilent').checked;
    const powerMode = $('#powerMode').value;
    $('#powerMode').disabled=true;
    $('#toneForSilent').disabled = true;
    $('#previewAlerts').disabled = true;
    $('#illustratedAlerts').disabled = true;
    $('#artPicker').disabled = $('#alertTone').disabled = $('#testPrivateAlert').disabled =
      $('#discordAlerts').disabled = $('#discordLocked').disabled = true;
    try {
      const state = await phantom.privateAlerts.set({enabled,locked,art,tone,owner,illustrated,previews,toneForSilent,powerMode});
      if (owner !== alertOwner) return;
      renderAlertSettings(state);
      feedback.textContent = 'Saved for this profile.';
    } catch { await refreshAlerts(); feedback.textContent = 'Could not save alerts. Unlock a regular profile first.'; }
  };
  $('#illustratedAlerts').onchange = change;
  $('#artPicker').onchange = change;
  $('#alertTone').onchange = change;
  $('#discordAlerts').onchange = change;
  $('#toneForSilent').onchange = change;
  $('#previewAlerts').onchange = change;
  $('#discordBell').onclick = ()=>{
    openSettings();
    $('[data-section="notifications"]').click();
    $('.settings-main').scrollTop = 0;
  };
  refreshAlerts();
  $('#discordLocked').onchange = change;
  $('#powerMode').onchange = change;
  phantom.privateAlerts.onPower(renderPower);
  const banner = $('#privateBanner');
  let hideTimer;
  const showBanner = (art,details) => {
    clearPrivateBanner();
    paintAlert(banner,art);
    if (details) {
      banner.querySelector('.alert-brand').textContent = details.source || 'Discord';
      banner.querySelector('strong').textContent = [details.heading,details.detail].filter(Boolean).join(' · ');
    }
    banner.hidden = false;
    clearTimeout(hideTimer);
    hideTimer = setTimeout(clearPrivateBanner,4200);
  };
  $('#testPrivateAlert').onclick = async () => {
    feedback.textContent = 'Test requested. Check your Mac for the artwork and three-second chime.';
    if (!await phantom.privateAlerts.test()) feedback.textContent = failed;
  };
  phantom.privateAlerts.onChange(renderAlertSettings);
  phantom.privateAlerts.onEvent(event => {
    if (event.clear) {
      clearTimeout(hideTimer);
      clearPrivateBanner();
      $('#lockedAlert').hidden = true;
      return;
    }
    if (event.failed) {
      if (!lockScreenMode) { feedback.textContent = failed; showToast(failed); }
      return;
    }
    if (lockScreenMode) {
      paintAlert($('#lockedAlert'),event.art);
      $('#lockedAlert').hidden = false;
    } else if (!event.desktop && !$('#pinOverlay').classList.contains('show')) showBanner(event.art,event.details);
  });
  phantom.privateAlerts.onClick(id => {
    if (lockScreenMode || !tabs.has(id) || $('#pinOverlay').classList.contains('show')) return;
    closeInboxPanel();
    closeSettings();
    closeAllPopovers();
    activateTab(id);
  });
}

function initShell() {
  drawRange();
  // The window moves under the pointer. Keep a fixed screen-space offset
  // and retain the drag even when the pointer leaves the compact grip.
  const grip=$('.window-grip'),corner=$('.window-resize');
  let drag;
  window.addEventListener('pointerdown',e=>{
    if (!e.isPrimary) return;
    drag=null;
    const resize=e.target===corner;
    if (!hasBridge || (!resize && e.target!==grip) || e.button!==0) return;
    drag={id:e.pointerId,dx:e.screenX-(resize?window.outerWidth:window.screenX),
      dy:e.screenY-(resize?window.outerHeight:window.screenY),resize,moved:false};
    e.target.setPointerCapture(e.pointerId);
  },true);
  const moveWindow=e=>(drag.resize?phantom.window.resize:phantom.window.move)(Math.round(e.screenX-drag.dx),Math.round(e.screenY-drag.dy));
  window.addEventListener('pointermove',e=>{
    if (drag?.id!==e.pointerId || !(e.buttons&1)) return;
    drag.moved=true;
    moveWindow(e);
  },true);
  window.addEventListener('pointerup',e=>{
    if (drag?.id!==e.pointerId) return;
    // Some input devices coalesce a short drag into just down and up.
    if (!drag.moved) moveWindow(e);
    drag=null;
  },true);
  for (const type of ['pointercancel','blur']) window.addEventListener(type,()=>{drag=null;});
  const sync = new MutationObserver(() => {
    $('.app').inert = !$('#inboxShade').hidden || $('#pinOverlay').classList.contains('show');
    if (overlayOpen()) hideAllTabViews();
    else if (activeTab()?.url && hasBridge) phantom.tabViews.show(activeTabId,getContentBounds());
  });
  for (const id of overlays) sync.observe(document.getElementById(id),{attributes:true,attributeFilter:['class','style','hidden']});
  for (const el of $$('[data-tip]')) {
    el.title = el.dataset.tip;
    el.setAttribute('aria-label',el.title);
  }
  for (const el of $$('.settings-nav-item,.pp-item,.vault-state-option,.ctx-item,#closePin')) {
    el.role = 'button';
    el.tabIndex = 0;
    el.onkeydown = e => { if (['Enter',' '].includes(e.key)) { e.preventDefault(); el.click(); } };
  }
  for (const el of $$('.s-toggle input,.s-select')) {
    const title = el.closest('.s-row')?.querySelector('strong')?.textContent;
    if (title) el.setAttribute('aria-label', title);
  }
  for (const key of Object.keys(partitionByContainer)) {
    const name = key[0].toUpperCase()+key.slice(1);
    $('#cookieTarget').add(new Option(name,key));
    const button = document.createElement('button');
    button.textContent = name;
    button.dataset.space = key;
    button.style.setProperty('--tint','var(--c-'+key+')');
    button.onclick = () => {
      const tab = activeTab();
      if (!tab || tab.url) return;
      tab.container = key;
      renderTab(tab);
      updateToolbarForTab(tab);
      snapshotTabs();
      $('#dashboardSearch').focus();
    };
    $('#spaces').append(button);
  }
  document.addEventListener('keydown',e=>{
    if(e.key==='Escape') { closeAllPopovers(); hideTabContextMenu(); }
  });
  $('#profileChip').onclick = e => { e.stopPropagation(); $('#btnPrivacy').click(); };
  $('#btnVpn').onclick = () => { openSettings(); $('[data-section="vpn"]').click(); };
  $('#importCookies').onclick = async e => {
    const button = e.currentTarget;
    const result = $('#importResult');
    button.disabled = true;
    result.textContent = '';
    try {
      const r = await phantom.cookies.import($('#cookieTarget').value);
      if (!r.canceled) result.textContent = r.error || r.imported + ' imported · ' + r.skipped + ' skipped. Reload open sites to use new cookies.';
    } catch { result.textContent = 'Import failed. Check your file and try again.'; }
    finally { button.disabled = false; }
  };
  if (!hasBridge) return;
  initAlerts();
  initOrion();
  function renderUpdates(state) {
    $('.s-version').textContent = 'RAM Browser · ' + state.version;
    $('#updateHeading').textContent = state.local ? 'Local app updates' : 'Automatic app updates';
    $('#autoUpdates').parentElement.hidden = $('#updateHint').hidden = !!state.local;
    $('#autoUpdates').disabled = !state.available;
    $('#autoUpdates').checked = state.enabled;
    $('#updateStatus').textContent = state.local || state.message;
  }
  $('[data-section="about"]').addEventListener('click',()=>phantom.updates.status().then(renderUpdates));
  phantom.updates.status().then(renderUpdates);
  phantom.updates.onChange(renderUpdates);
  $('#autoUpdates').onchange = async e => {
    e.target.disabled = true;
    try { renderUpdates(await phantom.updates.set(e.target.checked)); }
    catch { renderUpdates(await phantom.updates.status()); showToast('Could not save update preference.'); }
  };
  const toggle = $('#engineToggle');
  const locations = $('#engineCountry');
  function renderEngine(state) {
    const {available,phase,country,countries} = state;
    const active = phase === 'connected';
    const busy = phase === 'connecting' || phase === 'disconnecting';
    const blocked = phase === 'blocked';
    if (!locations.length) for (const name of countries) locations.add(new Option(name,name));
    if (country) locations.value = country;
    locations.disabled = !available || active || busy;
    $('#engineReconnect').checked = !!state.reconnect;
    $('#engineReconnect').disabled = busy || (!active && !state.reconnect);
    $('#reconnectHint').textContent = state.reconnect ?
      'All profiles · ' + state.reconnect + '. If reconnection fails, remote requests stay blocked.' :
      'Connect first to save a location. RAM waits for the route before restoring tabs.';
    $('#engineCleanup').hidden = !state.cleanupFailed;
    $('#engineReset').hidden = !blocked;
    $('#engineReset').textContent = $('#sRequireVpn').checked ? 'Reset VPN' : 'Use direct connection';
    toggle.disabled = busy || (!available && !active);
    toggle.textContent = active ? 'Disconnect' : blocked ? 'Retry' : busy ? 'Please wait…' : 'Connect';
    toggle.dataset.phase = phase;
    toggle.classList.toggle('danger',active);
    toggle.classList.toggle('primary',!active);
    $('#btnVpn').dataset.phase = phase;
    $('#btnVpn span').textContent = active ? 'VPN on' : 'VPN';
    $('#btnVpn').title = active ? 'CyberGhost · '+country : 'CyberGhost VPN';
    $('#btnVpn').setAttribute('aria-label',$('#btnVpn').title);
    for (const control of ['#sProxyUrl','#sVpnConnect','#sVpnDisconnect','#sTorEnabled']) {
      $(control).disabled = phase !== 'idle';
    }
    $('#engineState').textContent = !available ? 'CyberGhost engine missing' :
      active ? 'CyberGhost · '+country : blocked ? 'Connection stopped · Network blocked' :
      busy ? (phase === 'connecting' ? 'Connecting to '+country+'…' : 'Disconnecting…') : 'Disconnected';
    $('#engineHelp').textContent = !available ? 'Run npm run setup:vpn on Apple Silicon to install the engine.' :
      blocked ? 'Retry or reset the route to resume browsing. RAM has blocked remote requests.' :
      active ? 'RAM is using the selected proxy. Test your public IP below. Disconnect to switch countries.' :
      busy ? 'Remote requests are paused while the route changes.' :
      'Select a country to route RAM tabs through CyberGhost. Disconnect a custom proxy or Tor first.';
  }
  $('#engineReconnect').onchange = async e => {
    const input = e.target;
    input.disabled = true;
    try { renderEngine(await phantom.engine.reconnect(input.checked)); }
    catch { renderEngine(await phantom.engine.status()); showToast('Could not change startup routing.'); }
  };
  phantom.engine.status().then(renderEngine);
  phantom.engine.onChange(renderEngine);
  async function changeEngine(disconnect) {
    toggle.disabled = true;
    $('#engineReset').disabled = true;
    try {
      const state = await (disconnect ? phantom.engine.disconnect() : phantom.engine.connect(locations.value));
      if (state.error) showToast(state.error);
    } catch { showToast('Could not update CyberGhost. Check the network settings.'); }
    finally {
      $('#engineReset').disabled = false;
      renderEngine(await phantom.engine.status());
    }
  }
  toggle.onclick = () => changeEngine(toggle.dataset.phase === 'connected');
  $('#engineReset').onclick = () => changeEngine(true);
  phantom.session.onReset(resetPanicUI);
  phantom.session.onFailure(()=>showToast('Wipe incomplete. Try again before continuing.',6000));
  phantom.session.onContainerCleared(c=>{
    for(const t of [...tabs.values()]) if(t.container===c && t.url) closeTab(t.id);
  });
}
