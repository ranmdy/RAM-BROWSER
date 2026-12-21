'use strict';

const { notificationStyle } = require('./alert-styles');

// Locked alerts and the OS notification history never include message text.
const groupId = 'ram-private-alerts';
const message = 'You have a new notification.';
function isDiscord(url) {
  try { return new URL(url).origin === 'https://discord.com' && url.startsWith('https://'); }
  catch { return false; }
}

function previewText(value, size) {
  if (typeof value !== 'string') return '';
  const text = value.slice(0,size*2).replace(/[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g,' ')
    .replace(/\s+/g,' ').trim();
  const chars = Array.from(text);
  return chars.length > size ? chars.slice(0,size-1).join('') + '…' : text;
}

function discordDetails(payload,title) {
  const sender = previewText(payload?.title,80);
  const preview = previewText(payload?.body,180);
  const badge = /^\s*\((\d{1,6}\+?)\)\s*Discord\b/i.exec(title);
  const total = badge && parseInt(badge[1],10)>0 ? badge[1]+' unread' : '';
  if (!sender && !preview && !total) return null;
  return {heading:sender || (preview ? 'Discord' : total), detail:preview || (sender ? total : ''), total};
}

function createPrivateAlerts({ Notification, desktop, platform = process.platform, now = Date.now, burstLimit = 10 }) {
  const pending = new Set();
  let recent = [];
  let used = false;
  function clear() {
    desktop?.clear();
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
  function show({ focus, failed, style, details, silent = false, test = false, stack = false, companion = false }) {
    const illustrated = desktop?.available(style);
    if (!illustrated && !Notification.isSupported()) return false;
    // Bound native popup spam from a runaway page. No message IDs or content
    // are used for tracking, grouping or deduplication.
    const time = now();
    recent = recent.filter(stamp => time - stamp < 5000);
    if (recent.length >= burstLimit) return false;
    recent.push(time);
    let item;
    try {
      const body = test ? 'This is a test notification.' : message;
      if (illustrated) {
        const shown = desktop.show({style,body,details,focus,failed,silent,stack,companion});
        if (!companion || !Notification.isSupported()) return shown;
        silent = true;
      }
      const appearance = notificationStyle(style,platform);
      if (silent) delete appearance.sound;
      item = new Notification({
        title:details ? 'Discord' : 'RAM Browser',
        body:stack ? (details?.source || body) : (details?.total || body),
        groupId, silent, ...appearance
      });
      if (pending.size >= (stack ? 100 : 50)) {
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

module.exports = { createPrivateAlerts, isDiscord, discordDetails };
