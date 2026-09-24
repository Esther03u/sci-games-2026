import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

// Reversible copy of a referee PIN so an admin can look it up again
// (/admin/pins → "ดู PIN", migration 013). The bcrypt `pin_hash` is still what
// PIN login checks; this is only for showing the number.
//
// AES-256-GCM with a random 12-byte IV per PIN. The key lives in the env
// (PIN_ENCRYPTION_KEY, base64 of 32 bytes), never in the database, so a copy
// of `sport_pins` alone does not reveal any PIN.
//
// Stored as  v1:<iv>:<tag>:<ciphertext>  (base64url parts). The version tag
// leaves room to rotate the key or algorithm later.

const VERSION = 'v1';

function readKey() {
  const raw = process.env.PIN_ENCRYPTION_KEY;
  if (!raw) return null;
  const key = Buffer.from(raw, 'base64');
  if (key.length !== 32) throw new Error('PIN_ENCRYPTION_KEY must be base64 of 32 bytes');
  return key;
}

/** True when PINs created now can be revealed later. */
export function pinEncryptionConfigured() {
  try {
    return readKey() !== null;
  } catch {
    return false;
  }
}

/**
 * @param {string} pin  6 digits
 * @returns {string|null} stored form, or null when no key is configured
 *   (the PIN still works; it just cannot be shown again)
 */
export function encryptPin(pin) {
  const key = readKey();
  if (!key) return null;
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const ct = Buffer.concat([cipher.update(String(pin), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [VERSION, iv.toString('base64url'), tag.toString('base64url'), ct.toString('base64url')].join(':');
}

/**
 * @param {string} stored  value from encryptPin
 * @returns {string} the PIN
 * @throws when the key is missing/wrong or the value was altered
 */
export function decryptPin(stored) {
  const key = readKey();
  if (!key) throw new Error('PIN_ENCRYPTION_KEY is not set');
  const [version, iv, tag, ct] = String(stored || '').split(':');
  if (version !== VERSION || !iv || !tag || !ct) throw new Error('unknown PIN format');
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64url'));
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(ct, 'base64url')), decipher.final()]).toString('utf8');
}
