'use strict';
// Best-effort page API mitigations. No profile, keys or IPC bridge in page code.
const { webFrame, ipcRenderer, contextBridge } = require('electron');

// Only the opted-in top document can request alerts. Never forward icons,
// links, account IDs or arbitrary notification options. Native web and
// worker permissions stay denied, including when previews are on.
if (process.isMainFrame && location.origin === 'https://discord.com') {
  let installed = false;
  let enabled = false;
  let previews = false;
  const eventName = 'ram-alert-' + crypto.randomUUID();
  function updateMode(mode) {
    previews = mode.previews;
    if (enabled === mode.enabled) return;
    enabled = mode.enabled;
    if (installed) window.dispatchEvent(new CustomEvent(eventName+'-enabled',{detail:enabled}));
  }
  ipcRenderer.on('private-alert:mode',(_event,mode)=>updateMode(mode));
  ipcRenderer.on('private-alert:enable',install);
  install();

  function install() {
    const mode = ipcRenderer.sendSync('private-alert:allowed');
    if (!mode) return;
    updateMode({enabled:true,previews:mode.previews});
    if (installed) return;
    installed = true;
    window.addEventListener(eventName, event => {
      if (!enabled) return;
      const data = event.detail;
      const payload = {silent:data?.silent === true};
      if (previews) {
        payload.title = typeof data?.title === 'string' ? data.title.slice(0,160) : '';
        payload.body = typeof data?.body === 'string' ? data.body.slice(0,360) : '';
      }
      ipcRenderer.send('private-alert:signal',payload);
    });
    contextBridge.executeInMainWorld({
      args:[eventName],
      func: name => {
        let allowed = true;
        let status;
        const permission = () => allowed ? 'granted' : 'denied';
        window.addEventListener(name+'-enabled',event=>{
          allowed = event.detail === true;
          status?.dispatchEvent(new Event('change'));
        });
        // Keep both page permission checks consistent without granting the
        // session native notification access or modifying other permissions.
        const permissions = navigator.permissions;
        if (permissions) {
          const query = permissions.query.bind(permissions);
          permissions.query = async descriptor => {
            if (descriptor?.name !== 'notifications') return query(descriptor);
            if (!status) {
              const native = await query(descriptor);
              status ??= Object.defineProperty(native,'state',{get:permission});
            }
            return status;
          };
        }
        function signal(title,options) {
          if (!allowed) return false;
          window.dispatchEvent(new CustomEvent(name,{
            detail:{title,body:options?.body,silent:options?.silent === true}
          }));
          return true;
        }
        class PrivateNotification extends EventTarget {
          static get permission() { return permission(); }
          static async requestPermission(callback) {
            if (typeof callback === 'function') callback(permission());
            return permission();
          }
          constructor(title,options) {
            super();
            const shown = signal(title,options);
            queueMicrotask(() => {
              const e = new Event(shown ? 'show' : 'error');
              this.dispatchEvent(e);
              if (shown) this.onshow?.(e);
              else this.onerror?.(e);
            });
          }
          close() {
            const e = new Event('close');
            this.dispatchEvent(e);
            this.onclose?.(e);
          }
        }
        Object.defineProperty(window, 'Notification', { configurable:true, value:PrivateNotification });
        if (window.ServiceWorkerRegistration) {
          ServiceWorkerRegistration.prototype.showNotification = async (title,options) => {
            if (!signal(title,options)) throw new DOMException('Notifications disabled','NotAllowedError');
          };
        }
      }
    });
  }
}

const MAIN_WORLD_PATCHES = `(() => {
  'use strict';
  // ── Fingerprint hardening ─────────────────────────────────────────────────

  // 1. Canvas noise — imperceptible per-session noise on pixel reads so
  //    trackers can't use canvas fingerprinting.
  try {
    const origGetImageData = CanvasRenderingContext2D.prototype.getImageData;
    CanvasRenderingContext2D.prototype.getImageData = function(...args) {
      const imageData = origGetImageData.apply(this, args);
      const data = imageData.data;
      for (let i = 0; i < data.length; i += 4) {
        data[i]     = Math.max(0, Math.min(255, data[i]     + (Math.random() < 0.03 ? 1 : 0)));
        data[i + 2] = Math.max(0, Math.min(255, data[i + 2] + (Math.random() < 0.03 ? 1 : 0)));
      }
      return imageData;
    };

    const origToDataURL = HTMLCanvasElement.prototype.toDataURL;
    HTMLCanvasElement.prototype.toDataURL = function(...args) {
      const ctx = this.getContext('2d');
      if (ctx) {
        ctx.save();
        ctx.globalAlpha = 0.001;
        ctx.fillStyle = 'rgba(' + Math.floor(Math.random()*2) + ',' + Math.floor(Math.random()*2) + ',' + Math.floor(Math.random()*2) + ',0.001)';
        ctx.fillRect(0, 0, 1, 1);
        ctx.restore();
      }
      return origToDataURL.apply(this, args);
    };
  } catch {}

  // 2. AudioContext fingerprint noise
  try {
    const origGetChannelData = AudioBuffer.prototype.getChannelData;
    AudioBuffer.prototype.getChannelData = function(...args) {
      const data = origGetChannelData.apply(this, args);
      for (let i = 0; i < data.length; i += 100) {
        data[i] += (Math.random() - 0.5) * 0.0001;
      }
      return data;
    };
  } catch {}

  // 3. Hardware concurrency — report 4 regardless of real core count
  try {
    Object.defineProperty(navigator, 'hardwareConcurrency', { get: () => 4 });
  } catch {}

  // 4. Device memory — report 4GB regardless of actual RAM
  try {
    Object.defineProperty(navigator, 'deviceMemory', { get: () => 4 });
  } catch {}

  // 5. Font enumeration — block document.fonts.check() as a fingerprint vector
  try {
    if (document.fonts) {
      const origCheck = document.fonts.check.bind(document.fonts);
      const GENERIC = new Set(['serif', 'sans-serif', 'monospace', 'cursive', 'fantasy', 'system-ui']);
      document.fonts.check = function(font, text) {
        try {
          const family = font.replace(/\\d+px\\s+/, '').trim().toLowerCase().replace(/['"]/g, '');
          if (!GENERIC.has(family)) return false;
        } catch {}
        return origCheck(font, text);
      };
    }
  } catch {}

})();`;

webFrame.executeJavaScript(MAIN_WORLD_PATCHES).catch(() => {});
