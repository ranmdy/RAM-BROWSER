'use strict';

// Profile metadata stays readable. PIN-less keys are sealed by the OS.
// Legacy keys migrate in one atomic index replacement before any window opens.
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { generateKey, encryptJson, decryptJson } = require('./encryption');
const { verifyPin, deriveProfileKey, setPin, setDecoyPin } = require('./pin');

const { defaultStyle } = require('../privacy/alert-styles');
const { seal, unseal, replaceFile } = require('./secure-store');

function decodeKey(encoded) {
  const key = Buffer.from(encoded, 'base64');
  if (key.length !== 32 || key.toString('base64') !== encoded) throw Error('Invalid profile key');
  return key;
}

async function migrateKeys(index) {
  let changed = false;
  for (const profile of index.profiles) {
    if (!profile.hasPin && profile.keyBase64) {
      const key = decodeKey(profile.keyBase64);
      if (profile.keySafe) {
        if (!(await resolveKey(profile)).equals(key)) throw Error('Conflicting profile keys');
      } else {
        profile.keySafe = await seal(key.toString('base64'));
      }
    }
    if ('keyBase64' in profile) {
      delete profile.keyBase64;
      changed = true;
    }
  }
  if (changed) await saveIndex(index);
}

let profilesRoot;  // set via init()
// Atomic renames protect individual writes. Serialize the full read/modify/
// write cycle too, so two windows cannot publish competing stale indexes.
let indexWrites=Promise.resolve();
function serialIndexMutation(fn) {
  return (...args)=>{
    const result=indexWrites.then(()=>fn(...args));
    indexWrites=result.catch(()=>{});
    return result;
  };
}

const DEFAULT_PROFILE_NAME = 'Personal';
const DEFAULT_PROFILE_COLOR = '#a78bfa';

const CONTAINERS = ['default', 'work', 'social', 'finance', 'research'];

// ── init ──────────────────────────────────────────────────────────────────────

/**
 * Initialise the profile manager.
 * @param {string} userDataPath  app.getPath('userData')
 * @param {boolean} discordWorkspace Seed only a completely new workspace.
 */
async function init(userDataPath,discordWorkspace = false) {
  profilesRoot = path.join(userDataPath, 'profiles');
  await fs.mkdir(profilesRoot, { recursive: true });

  // Create default profile if none exist
  const index = await loadIndex();
  await migrateKeys(index);
  if (index.profiles.length === 0) {
    if (discordWorkspace) await createProfile({name:'Discord'},undefined,true);
    else await createProfile({ name: DEFAULT_PROFILE_NAME, color: DEFAULT_PROFILE_COLOR });
    return true;
  }
}

// ── index ─────────────────────────────────────────────────────────────────────

async function loadIndex() {
  const indexPath = path.join(profilesRoot, 'profiles-index.json');
  try {
    const raw = await fs.readFile(indexPath, 'utf8');
    return JSON.parse(raw);
  } catch (err) {
    // Never replace an existing profile index after a read or parse failure.
    if (err.code !== 'ENOENT') throw err;
    return { version: 1, activeUuid: null, profiles: [] };
  }
}

async function saveIndex(index) {
  await replaceFile(path.join(profilesRoot, 'profiles-index.json'), JSON.stringify(index, null, 2));
}

// ── profile CRUD ──────────────────────────────────────────────────────────────

/**
 * Create a new profile.
 * @param {object} opts
 * @param {string} opts.name
 * @param {string} [opts.color]
 * @param {boolean} [opts.hidden]
 * @param {string} [opts.pin]             Optional PIN to protect the profile
 * @param {string} [opts.decoyPin]        Optional decoy PIN
 * @param {string} [opts.decoyTargetUuid] UUID to load when decoy PIN is entered
 * @param {function} [initializeSaved] Synchronously seed a new persistent profile before publishing.
 * @returns {Promise<object>}  Profile descriptor
 */
async function createProfile(opts = {}, initializeSaved, discordWorkspace = false) {
  const { name, color = '#a78bfa', hidden = false, pin, decoyPin, decoyTargetUuid } = opts;

  const uuid = crypto.randomUUID();
  const profileDir = path.join(profilesRoot, uuid);
  const generated = pin ? null : generateKey();
  const keySafe = pin ? null : await seal(generated.toString('base64'));
  await fs.mkdir(profileDir, { recursive: true, mode: 0o700 });

  let hasPinFlag = false;
  let hasDecoyFlag = false;

  // Profile-level encryption key:
  //  - PIN profiles derive the key during setup and on each unlock.
  //  - PIN-less profiles: random key, protected via safeStorage below.
  let key;
  if (pin) {
    key = await setPin(profileDir, pin);
    hasPinFlag = true;
  } else {
    key = generated;
  }

  if (decoyPin) {
    // The decoy PIN maps to decoyTargetUuid (a separate profile with its own
    // key) — it never decrypts this profile's prefs, so no key is derived here.
    await setDecoyPin(profileDir, decoyPin);
    hasDecoyFlag = true;
  }

  // Write initial encrypted prefs
  const index = await loadIndex();
  const prefs = defaultPrefs(name, color);
  prefs.privateAlerts = { enabled:discordWorkspace, locked:false, ...defaultStyle(index.profiles.length) };
  await writePrefs(uuid, prefs, key);


  const descriptor = {
    uuid,
    name: prefs.name,
    color,
    hidden,
    hasPin: hasPinFlag,
    pinLength: pin ? String(pin).length : null,
    hasDecoy: hasDecoyFlag,
    decoyTargetUuid: decoyTargetUuid || null,
    createdAt: Date.now(),
    keySafe
  };

  // Only the main process can supply this callback. Finish a new import
  // before publishing the profile, leaving the active profile untouched.
  if (initializeSaved || discordWorkspace) {
    try { initializeSaved?.(profileDir,key); }
    catch (err) { await fs.rm(profileDir,{recursive:true,force:true}); throw err; }
    Object.assign(descriptor,{rememberSignIns:true,savedWipeMs:0,savedWipeOnQuit:false});
  }
  index.profiles.push(descriptor);
  if (!index.activeUuid) {
    index.activeUuid = uuid;
  }
  try { await saveIndex(index); }
  catch (error) {
    index.profiles = index.profiles.filter(p=>p.uuid!==uuid);
    if (index.activeUuid===uuid) index.activeUuid=null;
    await fs.rm(profileDir,{recursive:true,force:true});
    throw error;
  }

  return descriptor;
}

/**
 * List all non-hidden profiles (plus hidden ones if includeHidden is true).
 * @param {boolean} [includeHidden]
 * @returns {Promise<object[]>}
 */
async function listProfiles(includeHidden = false) {
  const index = await loadIndex();
  return index.profiles.filter((p) => includeHidden || !p.hidden);
}

/**
 * Get a profile descriptor by UUID.
 * @param {string} uuid
 * @returns {Promise<object|null>}
 */
async function getProfile(uuid) {
  const index = await loadIndex();
  return index.profiles.find((p) => p.uuid === uuid) || null;
}

/**
 * Get the currently active profile descriptor.
 * @returns {Promise<object|null>}
 */
async function getActiveProfile() {
  const index = await loadIndex();
  if (!index.activeUuid) return null;
  return getProfile(index.activeUuid);
}

/**
 * Switch to a profile, verifying PIN if required.
 *
 * @param {string} uuid
 * @param {string} [pin]  Required if the profile has a PIN
 * @returns {Promise<{result: 'ok'|'decoy'|'pin-required'|'invalid-pin', profile: object|null, key: Buffer|null}>}
 */
async function switchProfile(uuid, pin, verified) {
  const profile = await getProfile(uuid);
  if (!profile) throw new Error(`Profile not found: ${uuid}`);

  const profileDir = path.join(profilesRoot, uuid);

  // Profile has a PIN → verify
  if (profile.hasPin) {
    if (!pin) return { result: 'pin-required', profile: null, key: null };

    const verification = verified ?? await verifyPin(profileDir, pin);

    if (verification === 'decoy') {
      // Load the decoy target instead (silently)
      const targetUuid = profile.decoyTargetUuid;
      if (targetUuid) {
        const targetProfile = await getProfile(targetUuid);
        if (!targetProfile || targetProfile.hasPin || targetUuid===uuid)
          return {result:'invalid-pin',profile:null,key:null};
        const targetKey = await resolveKey(targetProfile, null);
        // Ghost-mode consistency: heal the decoy target's prefs the same
        // way a real unlock would.
        await healPrefs(targetUuid, targetKey, targetProfile);
        await activateProfile(targetUuid);
        return { result: 'decoy', profile: targetProfile, key: targetKey };
      }
      // No decoy target configured: treat as invalid to avoid leaking info
      return { result: 'invalid-pin', profile: null, key: null };
    }

    if (verification !== 'valid') {
      return { result: 'invalid-pin', profile: null, key: null };
    }

    // Valid PIN
    const key = await deriveProfileKey(profileDir, pin);
    // Self-heal: pre-fix PIN profiles have prefs.enc under a lost key —
    // regenerate defaults under the PIN-derived key (invisible to the user).
    await healPrefs(uuid, key, profile);
    await activateProfile(uuid);
    return { result: 'ok', profile, key };
  }

  // No PIN: use stored key
  const key = await resolveKey(profile, null);
  await activateProfile(uuid);
  return { result: 'ok', profile, key };
}

/**
 * Delete a profile.
 * @param {string} uuid
 */
async function deleteProfile(uuid) {
  const index = await loadIndex();
  const idx = index.profiles.findIndex((p) => p.uuid === uuid);
  if (idx === -1) return;

  index.profiles.splice(idx, 1);

  if (index.activeUuid === uuid) {
    index.activeUuid = index.profiles[0]?.uuid || null;
  }

  await saveIndex(index);

  // Remove profile dir
  const profileDir = path.join(profilesRoot, uuid);
  await fs.rm(profileDir, { recursive: true, force: true });
}

/**
 * Update profile metadata (name, color, hidden).
 * @param {string} uuid
 * @param {object} updates  { name?, color?, hidden? }
 */
async function updateProfile(uuid, updates) {
  const index = await loadIndex();
  const profile = index.profiles.find((p) => p.uuid === uuid);
  if (!profile) throw new Error(`Profile not found: ${uuid}`);

  Object.assign(profile, updates);
  await saveIndex(index);

  // Also update encrypted prefs if name/color changed
  if (updates.name || updates.color) {
    const key = await resolveKey(profile, null);
    if (key) {
      const prefs = await readPrefs(uuid, key);
      // The index is authoritative for the name and color. Preserve the
      // encrypted file if it could not be read during this metadata change.
      if (!Object.keys(prefs).length) return;
      if (updates.name) prefs.name = updates.name;
      if (updates.color) prefs.color = updates.color;
      await writePrefs(uuid, prefs, key);
    }
  }
}

/**
 * Get the profile directory path.
 * @param {string} uuid
 * @returns {string}
 */
function profileDir(uuid) {
  return path.join(profilesRoot, uuid);
}

// ── prefs ─────────────────────────────────────────────────────────────────────

function defaultPrefs(name, color) {
  return {
    name: name || `Profile ${Date.now()}`,
    color: color || DEFAULT_PROFILE_COLOR,
    containers: CONTAINERS,
    wipeIntervalMs: 24 * 60 * 60 * 1000,
    rememberTabs: true,
    theme: 'dark'
  };
}

/**
 * Ensure prefs.enc is decryptable under `key`; self-heal if not.
 *
 * Profiles created with a PIN before the key-derivation fix had prefs.enc
 * encrypted under a random key that was never persisted — that data is
 * cryptographically unrecoverable. On unlock, detect this and regenerate
 * defaults under the (now re-derivable) key.
 *
 * Only rewrites on deterministic failure: GCM auth failure (wrong key) or
 * a missing file. Transient I/O errors never trigger a rewrite, so
 * recoverable data is never destroyed.
 *
 * @param {string} uuid
 * @param {Buffer|null} key
 * @param {object|null} profile  descriptor for default name/color
 * @returns {Promise<boolean>} true if prefs were regenerated
 */
async function healPrefs(uuid, key, profile) {
  if (!key) return false;
  const prefsPath = path.join(profilesRoot, uuid, 'prefs.enc');
  let blob = null;
  try {
    blob = await fs.readFile(prefsPath);
  } catch (err) {
    if (err?.code !== 'ENOENT') return false; // transient I/O — leave untouched
  }
  if (blob) {
    try {
      decryptJson(blob, key);
      return false; // readable — nothing to heal
    } catch {
      // Auth failure: encrypted under a lost key — unrecoverable by design.
    }
  }
  await writePrefs(uuid, defaultPrefs(profile?.name, profile?.color), key);
  return true;
}

async function readPrefs(uuid, key) {
  try {
    const prefsPath = path.join(profilesRoot, uuid, 'prefs.enc');
    const blob = await fs.readFile(prefsPath);
    return decryptJson(blob, key);
  } catch {
    return {};
  }
}

async function writePrefs(uuid, prefs, key) {
  const prefsPath = path.join(profilesRoot, uuid, 'prefs.enc');
  const blob = encryptJson(prefs, key);
  await replaceFile(prefsPath, blob);
}

// ── helpers ───────────────────────────────────────────────────────────────────

const activateProfile=serialIndexMutation(async uuid=>{
  const index = await loadIndex();
  if (!index.profiles.some(p=>p.uuid===uuid)) throw Error('Profile no longer exists');
  index.activeUuid = uuid;
  await saveIndex(index);
});

async function resolveKey(profile) {
  if (!profile || profile.hasPin) return null;
  if (!profile.keySafe) throw Error('Missing protected profile key');
  const { result } = await unseal(profile.keySafe);
  return decodeKey(result);
}

// ── hidden profile unlock-phrase ─────────────────────────────────────────────
const { deriveKey, generateSalt, encrypt, decrypt } = require('./encryption');
const UNLOCK_TOKEN = Buffer.from('RAM_HIDDEN_UNLOCK', 'utf8');

/**
 * Set a secret unlock phrase for a hidden profile.
 * This phrase is typed in the profile switcher to reveal the hidden profile.
 * Stored as a scrypt-derived hash (same mechanism as PIN).
 * @param {string} uuid
 * @param {string} phrase
 */
async function setUnlockPhrase(uuid, phrase) {
  const dir = path.join(profilesRoot, uuid);
  const salt = generateSalt();
  const key = await deriveKey(phrase, salt);
  const hash = encrypt(UNLOCK_TOKEN, key, salt);
  await fs.writeFile(path.join(dir, 'unlock-phrase.salt'), salt);
  await fs.writeFile(path.join(dir, 'unlock-phrase.hash'), hash);
}

/**
 * Try to match a phrase against all hidden profiles.
 * Returns the matching profile descriptor (and its key) or null.
 * @param {string} phrase
 * @returns {Promise<{profile: object, key: Buffer|null}|null>}
 */
async function unlockHiddenProfile(phrase) {
  const index = await loadIndex();
  const hiddenProfiles = index.profiles.filter((p) => p.hidden);

  for (const profile of hiddenProfiles) {
    const dir = path.join(profilesRoot, profile.uuid);
    try {
      const salt = await fs.readFile(path.join(dir, 'unlock-phrase.salt'));
      const hash = await fs.readFile(path.join(dir, 'unlock-phrase.hash'));
      const key = await deriveKey(phrase, salt);
      const plain = decrypt(hash, key);
      if (plain.equals(UNLOCK_TOKEN)) {
        if (profile.hasPin) return { profile, needsPin:true };
        const profileKey = await resolveKey(profile);
        await activateProfile(profile.uuid);
        return { profile, key: profileKey };
      }
    } catch {
      // Not this profile — continue
    }
  }
  return null;
}

module.exports = {
  init,
  createProfile:serialIndexMutation(createProfile),
  listProfiles,
  getProfile,
  getActiveProfile,
  switchProfile,
  deleteProfile:serialIndexMutation(deleteProfile),
  updateProfile:serialIndexMutation(updateProfile),
  flush:()=>indexWrites,
  readPrefs,
  writePrefs,
  healPrefs,
  profileDir,
  resolveKey,
  loadIndex,
  setUnlockPhrase,
  unlockHiddenProfile
};
