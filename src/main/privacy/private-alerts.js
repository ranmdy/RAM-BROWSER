'use strict';

const { notificationStyle } = require('./alert-styles');

// Never include site text or metadata in an alert.
const groupId = 'ram-private-alerts';
const message = 'You have a new notification.';
function isDiscord(url) {
  try { return new URL(url).origin === 'https://discord.com' && url.startsWith('https://'); }
  catch { return false; }
}

// Use the count at the start of a Discord tab title. A channel name or
// username containing a number later in the title is not an unread badge.
function unreadCount(title) {
  const badge = /^\s*\((\d{1,6})\+?\)\s*Discord\b/i.exec(title);
  if (badge) return Number(badge[1]);
  return /^\s*Discord\b/i.test(title) ? 0 : null;
}

// Track only the unread total and short-lived timestamps per document.
// Match a title change and a page notification in either order, one to one.
function createDiscordTracker(now = Date.now) {
  let previous = null;
  let unmatched = [];
  function accept(source) {
    const time = now();
    unmatched = unmatched.filter(entry => time - entry.time < 2000);
    const paired = unmatched.findIndex(entry => entry.source !== source);
    if (paired !== -1) {
      unmatched.splice(paired, 1);
      return false;
    }
    unmatched.push({source,time});
    if (unmatched.length > 20) unmatched.shift();
    return true;
  }
  return {
    baseline(title) { previous = unreadCount(title); },
    titleChanged(title) {
      const count = unreadCount(title);
      if (count === null) return false;
      const increased = previous !== null && count > previous;
      previous = count;
      return increased && accept('title');
    },
    pageAlert() { return accept('page'); }
  };
}

function createPrivateAlerts({ Notification, desktop, platform = process.platform, now = Date.now }) {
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
  function show({ focus, failed, style, test = false }) {
    const illustrated = desktop?.available(style);
    if (!illustrated && !Notification.isSupported()) return false;
    // Bound native popup spam from a runaway page. No message IDs or content
    // are used for tracking, grouping or deduplication.
    const time = now();
    recent = recent.filter(stamp => time - stamp < 5000);
    if (recent.length >= 10) return false;
    recent.push(time);
    let item;
    try {
      const body = test ? 'This is a test notification.' : message;
      if (illustrated) return desktop.show({style,body,focus,failed});
      item = new Notification({
        title:'RAM Browser', body,
        groupId, silent:false,
        ...notificationStyle(style,platform)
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

module.exports = { createPrivateAlerts, createDiscordTracker, isDiscord };
