'use strict';
const fs = require('node:fs/promises');
const { getDomain } = require('tldts');
const { isIP } = require('node:net');

const MAX_BYTES = 5 * 1024 * 1024;
function netscape(line) {
  const httpOnly = line.startsWith('#HttpOnly_');
  const fields = line.replace(/^#HttpOnly_/, '').split('\t');
  const [domain, subdomains, path, secure, expiry, name, value] = fields;
  if (fields.length !== 7 || ![subdomains, secure].every(v => /^(TRUE|FALSE)$/.test(v)) || !/^\d+$/.test(expiry)) return null;
  return { domain, path, name, value, httpOnly, secure: secure === 'TRUE',
    hostOnly: subdomains === 'FALSE', expirationDate: +expiry, session: expiry === '0' };
}

function normalize(c, now) {
  if (!c || typeof c.domain !== 'string' || typeof c.name !== 'string' || typeof c.value !== 'string') return;
  if (c.partitionKey != null || c.partitioned || c.firstPartyDomain || c.sameParty) return;
  if (['secure','httpOnly','hostOnly','session'].some(k => c[k] != null && typeof c[k] !== 'boolean')) return;
  const host = c.domain.toLowerCase().replace(/^\./, '');
  if (!host || host.length > 253 || isIP(host) || !getDomain(host, { allowPrivateDomains: true }) ||
      !host.split('.').every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))) return;
  const path = c.path ?? '/';
  if (typeof path !== 'string' || !path.startsWith('/') || /[\x00-\x1f;\x7f]/.test(path)) return;
  if (!/^[!#$%&'*+.^_`|~a-zA-Z0-9-]+$/.test(c.name) || /[\x00-\x1f;\x7f]/.test(c.value) ||
      Buffer.byteLength(c.name+c.value) > 4096) return;
  const hostOnly = c.hostOnly ?? !c.domain.startsWith('.');
  const secure = c.secure === true;
  if (/^__(Secure|Host)-/i.test(c.name) && !secure) return;
  if (/^__Host-/i.test(c.name) && (!hostOnly || path !== '/')) return;
  const sameSite = new Map([['strict','strict'],['lax','lax'],['none','no_restriction'],
    ['no_restriction','no_restriction'],['unspecified','unspecified']]).get(String(c.sameSite ?? 'unspecified').toLowerCase());
  if (!sameSite || (sameSite === 'no_restriction' && !secure)) return;
  const cookie = { url: 'https://' + host + '/', name: c.name, value: c.value, path, secure, httpOnly: c.httpOnly === true, sameSite };
  if (!hostOnly) cookie.domain = '.' + host;
  const expires = c.expirationDate ?? c.expires;
  if (!c.session && expires != null && expires !== -1) {
    if (!Number.isFinite(expires) || expires <= now || expires > 253402300799) return;
    cookie.expirationDate = expires;
  }
  return cookie;
}

function parseExport(input, now = Date.now()/1000) {
  if (Buffer.byteLength(input) > MAX_BYTES) throw new Error('File too large');
  const text = input.trimStart();
  let rows;
  if (text.startsWith('[') || text.startsWith('{')) {
    const json = JSON.parse(text);
    rows = Array.isArray(json) ? json : json.cookies;
  } else {
    rows = text.split(/\r?\n/).filter(l => l && (!l.startsWith('#') || l.startsWith('#HttpOnly_'))).map(netscape);
  }
  if (!Array.isArray(rows) || rows.length > 5000) throw new Error('Unsupported cookie export');
  const cookies = rows.map(c => normalize(c, now)).filter(Boolean);
  return { cookies, skipped: rows.length - cookies.length };
}

// A file path never comes from web content. Keep cookie values out of logs,
// the renderer, reports and snapshots. Recheck session identity after dialogs.
async function importCookies(dialog, win, destination, jar, valid, persistent = false) {
  const result = await dialog.showOpenDialog(win, { title: 'Choose a cookie export', properties: ['openFile'],
    filters: [{ name: 'JSON or Netscape cookies', extensions: ['json','txt'] }] });
  if (result.canceled || !valid()) return { canceled: true };
  let parsed;
  try {
    const file = await fs.open(result.filePaths[0], 'r');
    try {
      const stat = await file.stat();
      if (!stat.isFile() || stat.size > MAX_BYTES) throw new Error();
      parsed = parseExport(await file.readFile('utf8'));
    } finally { await file.close(); }
  } catch { return { error: 'Choose a JSON or cookies.txt export up to 5 MB and 5,000 cookies.' }; }
  const { cookies, skipped } = parsed;
  if (!cookies.length) return { error: 'No supported, unexpired cookies found.' };
  if (!valid()) return { canceled: true };
  const sites = [...new Set(cookies.map(c => c.domain || new URL(c.url).hostname))];
  const { response } = await dialog.showMessageBox(win, {
    type: 'warning', buttons: ['Cancel','Import'], defaultId: 0, cancelId: 0,
    message: 'Import ' + cookies.length + ' cookies into ' + destination + '?',
    detail: sites.slice(0,8).join(', ') + (sites.length > 8 ? ' and ' + (sites.length-8) + ' more' : '') +
      '\n\nOnly use your own trusted export. Cookies can replace sign-ins. ' +
      (persistent ? 'This profile saves eligible cookies on disk across restarts. ' : 'Cookies stay in memory until expiry, wipe or quit. ') +
      'The export file remains on disk.'
  });
  if (response !== 1 || !valid()) return { canceled: true };
  let imported = 0;
  for (const cookie of cookies) {
    if (!valid()) return { canceled: true };
    try { await jar.set(cookie); imported++; } catch { /* Never log the rejected cookie. */ }
  }
  return { imported, skipped: skipped + cookies.length - imported };
}

module.exports = { parseExport, importCookies };
