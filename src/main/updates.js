'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { replaceFile } = require('./profiles/secure-store');

// The local installer is separate from Electron's signed public release feed.
// Only read its status here. Nothing from the shell can stage or run code.
async function localUpdateStatus(app) {
  if (!app.isPackaged || process.platform!=='darwin' || app.getName()!=='RAM Browser') return null;
  const root=path.resolve(app.getPath('exe'),'../../../..','.ram-browser-updates');
  try {
    const state=JSON.parse(await fs.readFile(path.join(root,'pending.json'),'utf8'));
    if (Number.isSafeInteger(state.pid) && state.pid>1 && state.waiting===true) {
      process.kill(state.pid,0);
      return (state.rollback ? 'Previous build' : 'Local update')+' queued. Quit normally to install it on your next launch.';
    }
  } catch { /* No live installer. */ }
  return 'Local build. Updates are prepared on this Mac and installed after a normal quit. Your profile follows its existing wipe settings.';
}

function signedRelease(app) {
  if (process.platform !== 'darwin' || !app.isPackaged) return false;
  try {
    const bundle = path.resolve(app.getPath('exe'), '../../..');
    execFileSync('/usr/bin/codesign', ['--verify', '--strict', '-R',
      '=anchor apple generic and identifier "com.rambrowser.discord" and certificate leaf[field.1.2.840.113635.100.6.1.13] exists',
      bundle], {stdio:'ignore',timeout:15000});
    return true;
  } catch { return false; }
}

// Squirrel.Mac validates downloaded bundles against the installed signature.
// Never start network checks on development or ad hoc builds.
function createUpdates({ app, updater, notify, eligible = signedRelease }) {
  const file = path.join(app.getPath('userData'), 'automatic-updates.json');
  let available = false, enabled = false, timer, busy = false, ready = false;
  let message = 'Automatic updates require an Apple Developer ID release.';
  const status = () => ({ available, enabled, message, version:app.getVersion() });
  function show(value) {
    message = value;
    notify(status());
  }
  function check() {
    if (!available || !enabled || ready || busy) return;
    busy = true;
    show('Checking for updates…');
    try { updater.checkForUpdates(); }
    catch { failed(); }
  }
  function failed() {
    busy = false;
    show('Update check failed. RAM will retry tomorrow.');
  }
  function schedule() {
    clearInterval(timer);
    if (!enabled) {
      show(ready ? 'Update ready. Quit normally to install.' : 'Automatic checks are off.');
      return;
    }
    check();
    timer = setInterval(check, 24 * 60 * 60 * 1000);
    timer.unref();
  }
  async function init() {
    if (!eligible(app)) return;
    try {
      const url = 'https://update.electronjs.org/ranmdy/RAM-BROWSER/darwin-' + process.arch + '/' + app.getVersion();
      updater.on('error', failed);
      updater.on('update-available', () => show('Downloading a signed update…'));
      updater.on('update-not-available', () => { busy = false; show('RAM is up to date.'); });
      updater.on('update-downloaded', () => {
        ready = true;
        busy = false;
        show('Update ready. Quit normally to install.');
      });
      updater.setFeedURL({url});
      available = true;
      enabled = (await fs.readFile(file, 'utf8').catch(()=>'false')) === 'true';
      schedule();
    } catch { available = false; }
  }
  async function set(value) {
    if (!available || typeof value !== 'boolean') return status();
    await replaceFile(file, JSON.stringify(value));
    enabled = value;
    schedule();
    return status();
  }
  return { init, status, set };
}
module.exports = { createUpdates, localUpdateStatus };
