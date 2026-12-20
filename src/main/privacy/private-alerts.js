'use strict';

// Site text and metadata stay in the page. RAM receives only an event.
const groupId = 'ram-private-alerts';
const message = 'You have a new notification.';
function isDiscord(url) {
  try { return new URL(url).origin === 'https://discord.com' && url.startsWith('https://'); }
  catch { return false; }
}

function createPrivateAlerts({ Notification, platform = process.platform, now = Date.now }) {
  const pending = new Set();
  let recent = [];
  let used = false;
  function clear() {
    recent = [];
    for (const item of pending) {
      try { item.close(); } catch {}
    }
    pending.clear();
    if (used) {
      try { Notification.removeGroup?.(groupId); } catch {}
      used = false;
    }
  }
  function show({ focus, failed, test = false }) {
    if (!Notification.isSupported()) return false;
    // Bound native popup spam from a runaway page. No message IDs or content
    // are used for tracking, grouping or deduplication.
    const time = now();
    recent = recent.filter(stamp => time - stamp < 5000);
    if (recent.length >= 10) return false;
    recent.push(time);
    let item;
    try {
      item = new Notification({
        title:'RAM Browser', body: test ? 'This is a test notification.' : message,
        groupId, silent:false,
        ...(platform === 'darwin' ? {sound:'RamAlert.wav'} : {})
      });
      if (pending.size >= 50) {
        const oldest = pending.values().next().value;
        pending.delete(oldest);
        oldest.close();
      }
      pending.add(item);
      item.once('click', () => { if (pending.delete(item)) focus(); });
      item.once('close', () => pending.delete(item));
      item.once('failed', () => { if (pending.delete(item)) failed(); });
      item.show();
      used = true;
      return true;
    } catch {
      pending.delete(item);
      return false;
    }
  }
  return { clear, show };
}

module.exports = { createPrivateAlerts, isDiscord };
