'use strict';
// Unit tests run under Node. Keep the test key entirely outside application code.
const { generateKey, encrypt, decrypt } = require('../src/main/profiles/encryption');
const key = generateKey();
const mock = {
  available: true,
  isAsyncEncryptionAvailable: async () => mock.available,
  getSelectedStorageBackend: () => 'gnome_libsecret',
  encryptStringAsync: async value => encrypt(value, key),
  decryptStringAsync: async data => ({ result: decrypt(data, key).toString('utf8') })
};
require.cache[require.resolve('electron')] = { loaded: true, exports: { safeStorage: mock } };
module.exports = mock;
