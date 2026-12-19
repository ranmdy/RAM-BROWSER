'use strict';

// PIN and decoy verification records are protected by the OS.
// Legacy raw records migrate only after successful verification.
const fs = require('node:fs/promises');
const path = require('node:path');
const { deriveKey, generateSalt, encrypt, decrypt } = require('./encryption');

// Try to load argon2; fall back to scrypt (encryption.js deriveKey) if unavailable
let argon2;
try {
  argon2 = require('argon2');
} catch {
  argon2 = null;
}

const ARGON2_OPTS = {
  type: argon2?.argon2id,
  memoryCost: 65536,   // 64 MB
  timeCost: 3,
  parallelism: 4,
  hashLength: 32,
  raw: true
};

const VERIFICATION_TOKEN = Buffer.from('RAM_BROWSER_PIN_VALID', 'utf8');

const { seal, unseal, replaceFile } = require('./secure-store');

async function saveRecord(dir, prefix, salt, hash) {
  const data = JSON.stringify({ salt: salt.toString('hex'), hash: hash.toString('hex') });
  const file = path.join(dir, prefix);
  await replaceFile(file + '.safe', await seal(data));
  await fs.rm(file + '.salt', { force: true });
  await fs.rm(file + '.hash', { force: true });
}

async function readRecord(dir, prefix) {
  const file = path.join(dir, prefix);
  let blob;
  try { blob = await fs.readFile(file + '.safe', 'utf8'); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  if (blob !== undefined) {
    const { result, shouldReEncrypt } = await unseal(blob);
    const { salt, hash } = JSON.parse(result);
    if (!/^[a-f0-9]{64}$/.test(salt) || !/^[a-f0-9]+$/.test(hash) || hash.length !== 2 * (60 + VERIFICATION_TOKEN.length)) throw Error('Damaged PIN record');
    return { salt: Buffer.from(salt, 'hex'), hash: Buffer.from(hash, 'hex'), migrate: shouldReEncrypt };
  }
  let salt;
  try { salt = await fs.readFile(file + '.salt'); }
  catch (error) {
    if (error.code === 'ENOENT' && prefix === 'pin-decoy') return null;
    throw error;
  }
  const hash = await fs.readFile(file + '.hash');
  if (salt.length !== 32 || hash.length !== 60 + VERIFICATION_TOKEN.length) throw Error('Damaged PIN record');
  return { salt, hash, migrate: true };
}

/**
 * Derive a 32-byte key from a PIN + salt.
 * Uses Argon2id if available, otherwise falls back to scrypt.
 * @param {string} pin
 * @param {Buffer} salt
 * @returns {Promise<Buffer>}
 */
async function deriveKeyFromPin(pin, salt) {
  if (argon2) {
    try {
      return await argon2.hash(pin, { ...ARGON2_OPTS, salt });
    } catch {
      // Argon2 error (e.g. salt too short) — fall through to scrypt
    }
  }
  return deriveKey(pin, salt);
}

async function setRecord(dir, prefix, pin) {
  const salt = generateSalt();
  const key = await deriveKeyFromPin(pin, salt);
  await saveRecord(dir, prefix, salt, encrypt(VERIFICATION_TOKEN, key, salt));
  return key;
}

const setPin = (dir, pin) => setRecord(dir, 'pin', pin);
const setDecoyPin = (dir, pin) => setRecord(dir, 'pin-decoy', pin);

/**
 * Remove the PIN from a profile (all storage forms).
 * @param {string} profileDir
 */
async function clearPin(profileDir) {
  await Promise.all([
    fs.unlink(path.join(profileDir, 'pin.safe')).catch(() => {}),
    fs.unlink(path.join(profileDir, 'pin.salt')).catch(() => {}),
    fs.unlink(path.join(profileDir, 'pin.hash')).catch(() => {})
  ]);
}

/**
 * Remove the decoy PIN from a profile (all storage forms).
 * @param {string} profileDir
 */
async function clearDecoyPin(profileDir) {
  await Promise.all([
    fs.unlink(path.join(profileDir, 'pin-decoy.safe')).catch(() => {}),
    fs.unlink(path.join(profileDir, 'pin-decoy.salt')).catch(() => {}),
    fs.unlink(path.join(profileDir, 'pin-decoy.hash')).catch(() => {})
  ]);
}

/**
 * Check whether a profile has a PIN set.
 * @param {string} profileDir
 * @returns {Promise<boolean>}
 */
async function hasPin(profileDir) {
  for (const file of ['pin.safe', 'pin.salt']) {
    try {
      await fs.access(path.join(profileDir, file));
      return true;
    } catch {}
  }
  return false;
}

/**
 * Check whether a profile has a decoy PIN set.
 * @param {string} profileDir
 * @returns {Promise<boolean>}
 */
async function hasDecoyPin(profileDir) {
  for (const file of ['pin-decoy.safe', 'pin-decoy.salt']) {
    try {
      await fs.access(path.join(profileDir, file));
      return true;
    } catch {}
  }
  return false;
}

/**
 * Verify a PIN against stored salt + hash.
 * @param {string} profileDir
 * @param {string} pin
 * @returns {Promise<'valid'|'decoy'|'invalid'>}
 */
async function verifyPin(profileDir, pin) {
  // Try real PIN first
  const realResult = await tryVerify(profileDir, 'pin', pin);
  if (realResult) return 'valid';

  // Try decoy PIN
  const decoyResult = await tryVerify(profileDir, 'pin-decoy', pin);
  if (decoyResult) return 'decoy';

  return 'invalid';
}

/**
 * Derive a profile encryption key from PIN + stored salt.
 * Only call this after verifyPin returns 'valid'.
 * @param {string} profileDir
 * @param {string} pin
 * @returns {Promise<Buffer>}
 */
async function deriveProfileKey(profileDir, pin) {
  const { salt } = await readRecord(profileDir, 'pin');
  return deriveKeyFromPin(pin, salt);
}

async function tryVerify(dir, prefix, pin) {
  const record = await readRecord(dir, prefix);
  if (!record) return false;
  const { salt, hash, migrate } = record;
  const key = await deriveKeyFromPin(pin, salt);
  let plaintext;
  try { plaintext = decrypt(hash, key); }
  catch { return false; }
  if (!plaintext.equals(VERIFICATION_TOKEN)) return false;
  if (migrate) await saveRecord(dir, prefix, salt, hash);
  return true;
}

module.exports = {
  setPin,
  setDecoyPin,
  clearPin,
  clearDecoyPin,
  hasPin,
  hasDecoyPin,
  verifyPin,
  deriveProfileKey,
  deriveKeyFromPin
};
