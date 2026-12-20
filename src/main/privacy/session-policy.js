'use strict';

const CONTAINERS = ['default', 'work', 'social', 'finance', 'research'];
const HOUR = 3600000;
const validInterval = ms => Number.isSafeInteger(ms) && ms >= HOUR && ms <= 168 * HOUR;

// Only the main process chooses partition identities. The renderer continues
// to send logical container names, never a filesystem path or profile ID.
function partitionsFor(uuid, remember, names = CONTAINERS) {
  if (remember && !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(uuid)) {
    throw Error('Invalid profile ID');
  }
  const prefix = remember ? 'persist:ram-' + uuid + '-' : 'ram-';
  return new Map(names.map(name => [name, prefix + name]));
}

// The on-disk mode and its cleanup settings are non-secret metadata. They must
// be available while the profile is locked so Panic can find the right store.
function policyFor(profile, prefs = {}) {
  const remember = profile.rememberSignIns === true;
  const ms = remember ? profile.savedWipeMs : prefs.wipeIntervalMs;
  return {
    remember,
    interval: validInterval(ms) ? ms : remember ? 0 : 24 * HOUR,
    wipeOnQuit: remember && profile.savedWipeOnQuit === true
  };
}

module.exports = { CONTAINERS, HOUR, validInterval, partitionsFor, policyFor };
