'use strict';

const { getDomain } = require('tldts');
const { sanitiseUrl, isLocalAddress } = require('../../shared/link-sanitiser');

function routeStatus({ ghost, proxyUrl, requireProxy, enforceProxy, changingRoute, routingError }) {
  const active = ghost.phase === 'connected';
  return { configured: active || Boolean(proxyUrl), proxyUrl, enforced: requireProxy, forced: enforceProxy,
    cyberghost: active ? ghost.country : '',
    blocked: changingRoute || routingError || (ghost.phase !== 'idle' && !active) ||
      (requireProxy && !proxyUrl && !active) };
}

// ── Tracker/ad block list ─────────────────────────────────────────────────────
// Domains that are blocked at the network request level.
// This is a curated baseline list of major trackers and ad networks.
// Subdomains are matched: e.g. 'doubleclick.net' blocks 'ad.doubleclick.net'.
const BLOCK_DOMAINS = new Set([
  // Google advertising
  'doubleclick.net', 'googleadservices.com', 'googlesyndication.com',
  'googletagmanager.com', 'googletagservices.com', 'google-analytics.com',
  'googleanalytics.com', 'adservice.google.com', 'pagead2.googlesyndication.com',
  // Meta / Facebook
  'connect.facebook.net', 'facebook.net',
  // Analytics
  'hotjar.com', 'fullstory.com', 'logrocket.com', 'clarity.ms',
  'mixpanel.com', 'segment.com', 'segment.io', 'amplitude.com',
  'heap.io', 'mouseflow.com', 'smartlook.com',
  // Ad networks
  'ads.twitter.com', 'static.ads-twitter.com',
  'snap.licdn.com', 'px.ads.linkedin.com',
  'criteo.com', 'criteo.net', 'outbrain.com', 'taboola.com',
  'adsrvr.org', 'moatads.com', 'rubiconproject.com', 'pubmatic.com',
  'openx.net', 'appnexus.com', 'adnxs.com', 'turn.com',
  'doubleverify.com', 'rlcdn.com', 'casalemedia.com',
  // Fingerprinting / tracking utilities
  'fingerprintjs.com',
  // Beacons / pixels
  'bat.bing.com', 'sc-static.net', 'scorecardresearch.com',
  'quantserve.com', 'chartbeat.com', 'parsely.com',
]);

function isBlockedDomain(rawUrl) {
  try {
    const hostname = new URL(rawUrl).hostname.toLowerCase();
    // Check exact match and all parent domains
    const parts = hostname.split('.');
    for (let i = 0; i < parts.length - 1; i++) {
      if (BLOCK_DOMAINS.has(parts.slice(i).join('.'))) return true;
    }
    return false;
  } catch {
    return false;
  }
}

function isNetworkRequest(rawUrl) {
  try {
    const { protocol } = new URL(rawUrl);
    return ['http:', 'https:', 'ws:', 'wss:'].includes(protocol);
  } catch {
    return false;
  }
}

function baseDomain(host) {
  return getDomain(host, { allowPrivateDomains:true }) || host;
}

function isThirdPartyScript(details) {
  // Block third-party scripts in the finance container
  try {
    if (details.resourceType !== 'script') return false;
    const reqHost = new URL(details.url).hostname;
    const ref = details.referrer || details.webContents?.getURL() || details.url;
    const refHost = new URL(ref).hostname;
    // Same host or subdomain relationship = first-party
    if (reqHost === refHost) return false;
    return baseDomain(reqHost) !== baseDomain(refHost);
  } catch {
    return false;
  }
}

function evaluateRequest(details, policy) {
  const { url, method, resourceType } = details;
  // A reset or mismatched route must also stop loopback traffic.
  if (isNetworkRequest(url) && (policy.suspend || (policy.blocked && !isLocalAddress(url)))) {
    return { cancel: true };
  }
  if (policy.trackerBlockEnabled && isBlockedDomain(url)) return { cancel: true };
  if (policy.isFinance && isThirdPartyScript(details)) return { cancel: true };

  if (policy.httpsOnlyEnabled && url.startsWith('http://') && !isLocalAddress(url)) {
    return { redirectURL: 'https:' + url.slice(5) };
  }

  const { linkSanitiserEnabled: strip, redirectBlockEnabled: unwrap } = policy;
  if ((strip || unwrap) && method === 'GET' && resourceType === 'mainFrame') {
    const redirectURL = sanitiseUrl(url, { strip, unwrap });
    // Avoid restarting navigation for cosmetic changes like an added trailing slash.
    let normalized = url;
    try { normalized = new URL(url).href; } catch {}
    if (redirectURL !== normalized) return { redirectURL, sanitised: true };
  }
  return { cancel: false };
}

module.exports = { routeStatus, evaluateRequest };
