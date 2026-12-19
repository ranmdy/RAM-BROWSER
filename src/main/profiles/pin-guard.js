'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { replaceFile } = require('./secure-store');

const validLimit = n => [3, 5, 10].includes(n);
async function read(file, fallback) {
  try { return JSON.parse(await fs.readFile(file, 'utf8')); }
  catch (error) { if (error.code !== 'ENOENT') throw error; return fallback; }
}

// One queue per browser process prevents simultaneous window submissions
// from racing a counter reset, a profile switch or a PIN change.
function createPinGuard({ root, wipe, now = Date.now }) {
  let work = Promise.resolve();
  const settings = path.join(root, 'pin-limit.json');
  function queue(fn) {
    const task = work.then(fn);
    work = task.catch(() => {});
    return task;
  }
  async function limit() {
    const value = await read(settings, null);
    if (value !== null && !validLimit(value)) throw Error('Invalid PIN limit');
    return value ?? 5;
  }
  function setLimit(n, migrate = false) {
    return queue(async () => {
      if (!validLimit(n)) throw Error('Invalid PIN limit');
      if (!migrate || await read(settings, null) === null) await replaceFile(settings, String(n));
      return limit();
    });
  }
  async function state(uuid) {
    if (!/^[a-f0-9-]{36}$/i.test(uuid)) throw Error('Invalid profile ID');
    const file = path.join(root, uuid, 'pin-attempts.json');
    const data = await read(file, { count: 0, until: 0, pending: false });
    if (!Number.isSafeInteger(data.count) || data.count < 0 || data.count > 10 ||
        !Number.isSafeInteger(data.until) || data.until < 0 || typeof data.pending !== 'boolean') {
      throw Error('Invalid PIN attempt record');
    }
    if (data.pending) {
      await wipe(uuid);
      await fs.unlink(file);
      return { file, count: 0, until: 0 };
    }
    return { file, ...data };
  }
  // Only an actual mismatch consumes an attempt. OS storage failures,
  // unavailable profiles and concurrent requests never trigger Panic.
  async function check(uuid, verify) {
    const { file, count, until } = await state(uuid);
    const seconds = Math.ceil((until - now()) / 1000);
    if (seconds > 0) return { result: 'locked', error: 'Wait ' + seconds + 's before trying again.' };
    const result = await verify();
    if (result !== 'invalid') {
      if (count) await fs.unlink(file);
      return { result };
    }
    const remaining = (await limit()) - count - 1;
    const delay = Math.min(60 * 2 ** count, 3600);
    const pending = remaining <= 0;
    await replaceFile(file, JSON.stringify({ count: count + 1, until: now() + delay * 1000, pending }));
    if (pending) {
      await wipe(uuid);
      await fs.unlink(file);
      return { result: 'panic', error: 'PIN limit reached. The profile session was cleared.' };
    }
    return { result: 'invalid-pin', error: 'Incorrect PIN. Wait ' + delay + 's. ' + remaining + ' attempts before Panic.' };
  }
  return { queue, check, limit, setLimit, recover: state, flush: () => work };
}

module.exports = { createPinGuard };
