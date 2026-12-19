'use strict';

const { safeStorage } = require('electron');
const fs = require('node:fs/promises');
const { randomUUID } = require('node:crypto');

function unavailable() {
  const error = Error('Secure storage is unavailable. Unlock your system keychain and retry.');
  error.code = 'KEYCHAIN_UNAVAILABLE';
  return error;
}

async function checkStorage() {
  if (!await safeStorage?.isAsyncEncryptionAvailable()) throw unavailable();
  if (process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text') {
    throw unavailable();
  }
}

async function unseal(hex) {
  try {
    await checkStorage();
    if (typeof hex !== 'string' || !/^(?:[a-f0-9]{2})+$/i.test(hex)) throw unavailable();
    const value = await safeStorage.decryptStringAsync(Buffer.from(hex, 'hex'));
    if (!value.result) throw unavailable();
    return value;
  } catch { throw unavailable(); }
}

async function seal(value) {
  try {
    await checkStorage();
    const blob = (await safeStorage.encryptStringAsync(value)).toString('hex');
    // Verify the protected copy before replacing any legacy material.
    if ((await unseal(blob)).result !== value) throw unavailable();
    return blob;
  } catch { throw unavailable(); }
}

async function replaceFile(file, data) {
  const temp = file + '.' + randomUUID() + '.tmp';
  try {
    await fs.writeFile(temp, data, { mode: 0o600, flag: 'wx', flush: true });
    await fs.rename(temp, file);
  } finally {
    await fs.rm(temp, { force: true });
  }
}

module.exports = { seal, unseal, replaceFile };
