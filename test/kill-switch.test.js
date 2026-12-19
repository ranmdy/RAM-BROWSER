'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { routeStatus, evaluateRequest } = require('../src/main/privacy/request-policy');

function request(url, policy = {}, details = {}) {
  return evaluateRequest({ url, method: 'GET', resourceType: 'mainFrame', ...details }, {
    trackerBlockEnabled: true, linkSanitiserEnabled: true, redirectBlockEnabled: true,
    ...policy
  });
}

describe('Route enforcement', () => {
  const idle = { ghost: { phase: 'idle' }, proxyUrl: '', requireProxy: true };
  const blocked = routeStatus(idle);
  for (const scheme of ['http', 'https', 'ws', 'wss']) {
    it('blocks remote ' + scheme + ' without a required proxy', () => {
      assert.equal(request(scheme + '://example.com/page', blocked).cancel, true);
    });
  }
  for (const host of ['localhost', '127.0.0.1', 'office-wifi.local']) {
    it('allows local ' + host + ' without a required proxy', () => {
      assert.equal(request('http://' + host + ':8080/', blocked).cancel, false);
    });
  }
  it('allows an applied proxy or explicit direct mode', () => {
    for (const overrides of [{ proxyUrl: 'http://127.0.0.1:8080' }, { requireProxy: false }]) {
      assert.equal(request('https://example.com/', routeStatus({ ...idle, ...overrides })).cancel, false);
    }
  });
  it('blocks remote requests during changes, routing errors or helper failure', () => {
    for (const overrides of [{ changingRoute: true }, { routingError: true }, { ghost: { phase: 'failed' } }]) {
      const route = routeStatus({ ...idle, requireProxy: false, ...overrides });
      assert.equal(request('https://example.com/', route).cancel, true);
    }
  });
  it('suspends even loopback on reset or route mismatch', () => {
    assert.equal(request('http://localhost/', { suspend: true }).cancel, true);
  });
});

describe('Navigation filtering', () => {
  it('strips tracking parameters while preserving content parameters', () => {
    const result = request('https://example.com/?utm_source=email&article=123&fbclid=XYZ');
    assert.deepEqual(result, { redirectURL: 'https://example.com/?article=123', sanitised: true });
  });
  it('allows clean URLs without cosmetic redirects', () => {
    assert.equal(request('https://example.com').cancel, false);
  });
  it('leaves POST requests and subresources unchanged', () => {
    for (const details of [{ method: 'POST' }, { resourceType: 'image' }]) {
      assert.equal(request('https://example.com/?utm_source=email', {}, details).cancel, false);
    }
  });
  it('obeys the tracker switch independently of parameter stripping', () => {
    const url = 'https://ad.doubleclick.net/';
    assert.equal(request(url).cancel, true);
    assert.equal(request(url, { trackerBlockEnabled: false }).cancel, false);
  });
  it('upgrades remote HTTP only after checking route enforcement', () => {
    const policy = { httpsOnlyEnabled: true };
    assert.equal(request('http://example.com/', policy).redirectURL, 'https://example.com/');
    assert.equal(request('http://localhost/', policy).cancel, false);
    assert.equal(request('http://example.com/', { ...policy, blocked: true }).cancel, true);
  });
});

describe('Finance container hardening', () => {
  const finance = { isFinance: true };
  const script = { resourceType: 'script', referrer: 'https://mybank.co.uk/dashboard' };
  it('blocks third-party scripts even without a .js suffix', () => {
    assert.equal(request('https://other.co.uk/assets', finance, script).cancel, true);
  });
  it('separates tenants on private suffixes', () => {
    const details = { ...script, referrer: 'https://bank.github.io/' };
    assert.equal(request('https://other.github.io/app.js', finance, details).cancel, true);
  });
  it('allows same-site scripts including subdomains', () => {
    for (const host of ['mybank.co.uk', 'static.mybank.co.uk']) {
      assert.equal(request('https://' + host + '/app.js', finance, script).cancel, false);
    }
  });
  it('allows cross-site images and scripts outside Finance', () => {
    const url = 'https://other.co.uk/app.js';
    assert.equal(request(url, finance, { ...script, resourceType: 'image' }).cancel, false);
    assert.equal(request(url, {}, script).cancel, false);
  });
});
