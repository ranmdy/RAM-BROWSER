'use strict';

/**
 * Screenshot and screen-capture protection for Ram Browser.
 *
 * Uses Electron's setContentProtection() which maps to:
 *   macOS  – NSWindowSharingNone (best effort, capture tools may ignore it)
 *   Windows – SetWindowDisplayAffinity(WDA_EXCLUDEFROMCAPTURE)
 *   Linux  – not supported by Electron (no-op)
 *
 * Also provides focus-loss overlay: when the window loses focus the renderer
 * can show a blur overlay so screen content is not readable at a glance.
 *
 * Safe screenshot tool:
 *   - Renderer requests capture via `screenshot:capture` IPC
 *   - Main captures only the requesting window’s own web contents
 *   - Renderer applies redaction and returns final base64 PNG
 */

const { powerMonitor } = require('electron');

let _window = null;
let _contentProtectionEnabled = false;
let _lockOnSleep = false;
let _lockCallback = null;
let watchingPower = false;

/**
 * Attach screenshot protection to a BrowserWindow.
 * @param {import('electron').BrowserWindow} win
 * @param {object} [opts]
 * @param {boolean} [opts.contentProtection]  Enable OS-level capture blocking (default true)
 * @param {boolean} [opts.lockOnSleep]        Lock profile when system sleeps (default true)
 * @param {Function} [opts.onLock]            Called when a lock event fires
 */
function attach(win, opts = {}) {
  _window = win;
  _lockOnSleep = opts.lockOnSleep !== false;
  _lockCallback = opts.onLock || null;

  const enableProtection = opts.contentProtection !== false;

  applyContentProtection(enableProtection);

  // Notify renderer when window focus changes so it can show/hide blur overlay
  win.on('focus', () => {
    if (!win.isDestroyed()) {
      win.webContents.send('window:focus', true);
    }
  });

  win.on('blur', () => {
    if (!win.isDestroyed()) {
      win.webContents.send('window:focus', false);
    }
  });

  // Lock on sleep
  if (_lockOnSleep && !watchingPower) {
    watchingPower = true;
    powerMonitor.on('suspend', () => {
      if (_lockOnSleep) triggerLock('sleep');
    });
    powerMonitor.on('lock-screen', () => {
      if (_lockOnSleep) triggerLock('lock-screen');
    });
  }
}

/**
 * Enable or disable OS-level content protection.
 * @param {boolean} enabled
 */
function applyContentProtection(enabled) {
  if (!_window || _window.isDestroyed()) return;
  try {
    _window.setContentProtection(enabled);
    _contentProtectionEnabled = enabled;
  } catch {
    // setContentProtection may not be available on all platforms/versions
  }
}

/**
 * Trigger a lock event (notify renderer to show PIN screen).
 * @param {'sleep'|'lock-screen'|'manual'} reason
 */
function triggerLock(reason) {
  // When a lock callback is attached it owns the lock policy (PIN-less
  // profile guard, auto-lock setting, multi-window broadcast). Sending
  // 'security:lock' directly here as well would bypass those guards.
  if (_lockCallback) {
    _lockCallback(reason);
    return;
  }

  if (_window && !_window.isDestroyed()) {
    _window.webContents.send('security:lock', { reason });
  }
}

/**
 * Returns whether content protection is currently active.
 * @returns {boolean}
 */
function isContentProtectionEnabled() {
  return _contentProtectionEnabled;
}

// Capture app-owned pixels without enumerating desktop windows or disabling
// OS protection. Native tab views render separately from the browser shell.
async function captureWindowFrame(targetWin) {
  const win = targetWin || _window;
  if (!win || win.isDestroyed()) return null;
  const view = win.contentView.children.find(child => child.webContents);
  const contents = view?.webContents || win.webContents;
  const bounds = view?.getBounds();
  const [width, height] = win.getContentSize();
  try {
    const frame = await contents.capturePage();
    if (frame.isEmpty() || contents.isDestroyed() || win.isDestroyed()) return null;
    return { dataUrl:frame.toDataURL(), bounds, width, height };
  } catch { return null; }
}

module.exports = {
  attach,
  applyContentProtection,
  triggerLock,
  isContentProtectionEnabled,
  captureWindowFrame
};
