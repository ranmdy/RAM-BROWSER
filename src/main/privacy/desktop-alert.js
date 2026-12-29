'use strict';

const {app, BrowserWindow, powerMonitor, screen} = require('electron');
const {pathToFileURL} = require('node:url');
const path = require('node:path');
const {resolveStyle, notificationStyle} = require('./alert-styles');

// A single transient, non-activating window. It has no browser preload,
// browsing session or access to profile data. Unlocked previews are
// plain text only and are discarded when the card closes.
function createDesktopAlert() {
  // One panel for regular profiles. In the Discord workspace show up to
  // three sources at once, with one audible tone in a simultaneous burst.
  const panels = Array.from({length:3},(_,i)=>createPanel(i));
  let lastTone = 0;
  function clear() { for (const panel of panels) panel.clear(); lastTone=0; }
  function watch(onLock) {
    panels[0].watch(locked=>{clear(); onLock(locked);});
    powerMonitor.on('suspend',clear);
  }
  function show(request) {
    if (!request.stack) return panels[0].show(request);
    const now = Date.now();
    const panel = panels.find(p=>p.idle());
    if (!panel) return true; // Overflow is still in the shared inbox.
    const silent = request.silent || now-lastTone<3000;
    if (!silent) lastTone=now;
    return panel.show({...request,silent});
  }
  return {clear,watch,show,available:panels[0].available,locked:panels[0].locked};
}

function createPanel(position) {
  let active = null;
  let screenLocked = false;
  let displayOff = false;
  let repeat = null;

  function clear() {
    const old = active;
    active = null;
    repeat = null;
    if (old && !old.isDestroyed()) old.destroy();
  }
  function watch(onLock) {
    powerMonitor.on('lock-screen', () => { screenLocked = true; clear(); onLock(true); });
    powerMonitor.on('unlock-screen', () => { screenLocked = false; onLock(displayOff); });
    powerMonitor.on('ram-display-sleep', off=>{
      if (displayOff===off) return;
      displayOff=off;
      if (off) clear();
      onLock(displayOff || screenLocked);
    });
    powerMonitor.on('suspend',clear);
  }
  function locked() {
    return displayOff || screenLocked || powerMonitor.getSystemIdleState(60) === 'locked';
  }
  function available(style) {
    return process.platform === 'darwin' && style?.illustrated && !locked();
  }
  function show({style, body, details, focus, failed, silent = false, companion = false}) {
    // Coalesce bursts without cutting off the first chime. A click
    // still targets the most recent matching tab.
    if (active && repeat?.({style,body,details,focus,failed,silent})) return true;
    clear();
    const {workArea} = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    const width = Math.min(420, workArea.width-24);
    const win = new BrowserWindow({
      width, height:134, x:workArea.x+workArea.width-width-10, y:workArea.y+8+position*128+(companion ? 108 : 0),
      show:false, frame:false, transparent:true, backgroundColor:'#00000000',
      focusable:false, fullscreenable:false, resizable:false, movable:false,
      minimizable:false, maximizable:false, skipTaskbar:true, hasShadow:false,
      acceptFirstMouse:true, type:'panel', roundedCorners:false,
      webPreferences:{
        preload:path.join(__dirname,'../alert-preload.js'),
        sandbox:true, nodeIntegration:false, contextIsolation:true,
        partition:'ram-illustrated-alert', autoplayPolicy:'no-user-gesture-required'
      }
    });
    active = win;
    let timer;
    const wc = win.webContents;
    function play() {
      clearTimeout(timer);
      if (!silent) wc.send('card:play');
      timer = setTimeout(clear,7500);
    }
    repeat = next => {
      if (style.art !== next.style.art || style.tone !== next.style.tone || body !== next.body) return false;
      // If still loading, keep one chime for any audible request in the burst.
      silent = win.isVisible() ? next.silent : silent && next.silent;
      details = next.details;
      if (win.isVisible()) wc.send('card:details',details);
      focus = next.focus;
      failed = next.failed;
      if (win.isVisible()) play();
      return true;
    };
    const fail = () => {
      if (active !== win) return;
      clear();
      failed();
    };
    win.once('closed',()=>{
      clearTimeout(timer);
      if (active === win) { active = null; repeat = null; }
    });
    wc.setWindowOpenHandler(()=>({action:'deny'}));
    wc.on('will-navigate', e=>e.preventDefault());
    wc.once('render-process-gone',fail);
    win.setAlwaysOnTop(true,'floating');
    win.setVisibleOnAllWorkspaces(true,{visibleOnFullScreen:true,skipTransformProcessType:true});
    wc.on('ipc-message',(event,channel)=>{
      if (active !== win || event.senderFrame !== wc.mainFrame) return;
      if (channel === 'card:ready') {
        wc.send('card:details',details);
        win.showInactive();
        play();
      } else if (channel === 'card:dismiss') clear();
      else if (channel === 'card:open') { clear(); focus(); }
      else if (channel === 'card:failed') fail();
    });
    timer = setTimeout(fail,5000);
    const folder = app.isPackaged ? process.resourcesPath : path.resolve(__dirname,'../../../build');
    const sound = pathToFileURL(path.join(folder,notificationStyle(style).sound)).href;
    win.loadFile(path.join(__dirname,'../../renderer/alert.html')).then(()=>{
      if (active === win) wc.send('card:init',{art:resolveStyle(style).art,sound,body,details});
    }).catch(fail);
    return true;
  }
  return {clear,available,watch,show,locked,idle:()=>!active};
}
module.exports = {createDesktopAlert};
