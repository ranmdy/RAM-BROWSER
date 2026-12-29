'use strict';

/**
 * Encrypted tab snapshot for Ram Browser.
 *
 * Saves the current set of open tabs (URL, title, pinned, container) to an
 * AES-256-GCM encrypted file under the active profile directory.
 *
 * The snapshot is read on startup unless a wipe removed it.
 * It is written on every tab change but debounced to avoid I/O thrashing.
 *
 * File location:
 *   <profileDir>/tab-snapshot.enc
 */

const fs = require('node:fs/promises');
const path = require('node:path');
const { encryptJson, decryptJson, generateKey } = require('../profiles/encryption');

const DEBOUNCE_MS = 800;
const SNAPSHOT_FILENAME = 'tab-snapshot.enc';

class TabSnapshotManager {
  /**
   * @param {string} profileDir  Absolute path to profile directory
   * @param {Buffer} key         32-byte AES key
   */
  constructor(profileDir, key) {
    this._dir = profileDir;
    this._key = key;
    this._debounceTimer = null;
    this._unavailable = false;
  }

  get _snapshotPath() {
    return path.join(this._dir, SNAPSHOT_FILENAME);
  }

  /**
   * Save a snapshot immediately (no debounce).
   * @param {Array<{url:string, title:string, pinned:boolean, container:string}>} tabs
   * @param {number} [activeIndex]
   */
  async writeDirect(tabs, activeIndex = 0, detached = []) {
    const snapshot = {
      version: detached.length ? 2 : 1,
      ...(detached.length ? {detached} : {}),
      capturedAt: Date.now(),
      activeIndex,
      tabs: tabs.map((t) => ({
        url: t.url || '',
        title: t.title || '',
        pinned: Boolean(t.pinned),
        ...(t.deferred === true ? {deferred:true} : {}),
        // Accept legacy `containerId` from old snapshots being re-written
        container: t.container || t.containerId || 'default'
      }))
    };

    if (!this._unavailable) await this._replace(snapshot, this._key);
  }

  async _replace(snapshot, key) {
    const tmp = this._snapshotPath + '.tmp';
    try {
      await fs.writeFile(tmp, encryptJson(snapshot, key), {mode:0o600, flush:true});
      await fs.rename(tmp, this._snapshotPath);
    } finally {
      await fs.rm(tmp,{force:true});
    }
  }

  /**
   * Save a snapshot with debounce (call on every tab change).
   * @param {Array} tabs
   * @param {number} [activeIndex]
   */
  write(tabs, activeIndex = 0, detached = []) {
    if (this._debounceTimer) clearTimeout(this._debounceTimer);
    this._queued = {tabs, activeIndex, detached};
    this._debounceTimer = setTimeout(() => this.flush().catch(() => {}), DEBOUNCE_MS);
  }

  /**
   * Read and decrypt the snapshot.
   * Only a missing file means a new session. Keep a failed restore intact
   * until a successful retry, an explicit reset or a privacy wipe.
   */
  async read() {
    try {
      await this.flush();
      const blob = await fs.readFile(this._snapshotPath);
      const snapshot = decryptJson(blob, this._key);
      if (!Array.isArray(snapshot?.tabs)) throw Error('Invalid saved tabs');
      for (const t of snapshot.tabs) {
        if (!t || typeof t.url !== 'string') throw Error('Invalid saved tab');
        if (!t.container && t.containerId) t.container = t.containerId;
      }
      this._unavailable = false;
      return snapshot;
    } catch (error) {
      this._unavailable = error.code !== 'ENOENT';
      return this._unavailable ? {unavailable:true} : null;
    }
  }

  // On normal shutdown commit the last tab change without waiting for the
  // debounce. On wipe discard it instead. Serialize writes to the same .tmp.
  async flush() {
    clearTimeout(this._debounceTimer);
    this._debounceTimer = null;
    const queued = this._queued;
    this._queued = null;
    if (queued) {
      this._pending = Promise.resolve(this._pending).catch(() => {}).then(() =>
        this.writeDirect(queued.tabs, queued.activeIndex, queued.detached));
    }
    await this._pending;
  }

  async settle() {
    this._queued = null;
    clearTimeout(this._debounceTimer);
    this._debounceTimer = null;
    await this._pending?.catch(() => {});
  }

  /**
   * Delete the snapshot file (called on panic / manual wipe).
   */
  async clear() {
    await this.settle();
    await clearSnapshotFiles(this._dir);
    this._unavailable = false;
    this._pending = null;
  }

  /**
   * Replace the encryption key (e.g. after a profile PIN change).
   * Reads the existing snapshot with the old key, re-encrypts with the new one.
   * @param {Buffer} oldKey
   * @param {Buffer} newKey
   */
  async rekey(oldKey, newKey) {
    // Keep the same queue while a PIN changes. A navigation arriving during
    // key derivation must never overwrite the new snapshot with the old key.
    const rotation = Promise.resolve(this._pending).then(async()=>{
      let blob;
      try {
        blob = await fs.readFile(this._snapshotPath);
      } catch (error) {
        if (error.code === 'ENOENT') return;
        throw error;
      }
      let snapshot;
      try { snapshot = decryptJson(blob, oldKey); }
      catch { return clearSnapshotFiles(this._dir); }
      await this._replace(snapshot,newKey);
    }).finally(()=>{ this._key = newKey; });
    this._pending = rotation.catch(()=>{
      this._unavailable = true;
    });
    await rotation;
  }
}

/**
 * Create a TabSnapshotManager for the given profile directory.
 * If no key is provided a fresh random one is generated (useful in tests).
 *
 * @param {string} profileDir
 * @param {Buffer} [key]
 * @returns {TabSnapshotManager}
 */
function createSnapshotManager(profileDir, key) {
  return new TabSnapshotManager(profileDir, key || generateKey());
}

async function clearSnapshotFiles(dir) {
  const file = path.join(dir, SNAPSHOT_FILENAME);
  await Promise.all([file, file + '.tmp'].map(name => fs.rm(name, { force: true })));
}

module.exports = { TabSnapshotManager, createSnapshotManager, clearSnapshotFiles };
