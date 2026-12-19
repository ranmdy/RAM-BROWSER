'use strict';
// Best-effort page API mitigations. No profile, keys or IPC bridge in page code.
const { webFrame } = require('electron');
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
