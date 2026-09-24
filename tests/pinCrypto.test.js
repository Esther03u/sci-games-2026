import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { randomBytes } from 'node:crypto';
import { decryptPin, encryptPin, pinEncryptionConfigured } from '@/lib/auth/pinCrypto';

const KEY = randomBytes(32).toString('base64');
let saved;

beforeEach(() => {
  saved = process.env.PIN_ENCRYPTION_KEY;
  process.env.PIN_ENCRYPTION_KEY = KEY;
});
afterEach(() => {
  if (saved === undefined) delete process.env.PIN_ENCRYPTION_KEY;
  else process.env.PIN_ENCRYPTION_KEY = saved;
});

describe('pinCrypto (ดู PIN, migration 013)', () => {
  it('round-trips a PIN, keeping leading zeros', () => {
    for (const pin of ['000123', '877000', '999999']) expect(decryptPin(encryptPin(pin))).toBe(pin);
  });

  it('stores v1:<iv>:<tag>:<ct> and never the digits themselves', () => {
    const stored = encryptPin('123456');
    expect(stored).toMatch(/^v1:[\w-]+:[\w-]+:[\w-]+$/);
    expect(stored).not.toContain('123456');
  });

  it('uses a fresh IV each time (same PIN → different stored value)', () => {
    expect(encryptPin('123456')).not.toBe(encryptPin('123456'));
  });

  it('refuses a tampered value and a different key', () => {
    const stored = encryptPin('123456');
    const [v, iv, tag, ct] = stored.split(':');
    const flipped = Buffer.from(ct, 'base64url');
    flipped[0] ^= 1;
    expect(() => decryptPin([v, iv, tag, flipped.toString('base64url')].join(':'))).toThrow();
    process.env.PIN_ENCRYPTION_KEY = randomBytes(32).toString('base64');
    expect(() => decryptPin(stored)).toThrow();
  });

  it('without a key: creating still works (null copy), revealing throws', () => {
    const stored = encryptPin('123456');
    delete process.env.PIN_ENCRYPTION_KEY;
    expect(pinEncryptionConfigured()).toBe(false);
    expect(encryptPin('123456')).toBeNull();
    expect(() => decryptPin(stored)).toThrow(/PIN_ENCRYPTION_KEY/);
  });

  it('rejects a key that is not 32 bytes and unknown formats', () => {
    process.env.PIN_ENCRYPTION_KEY = Buffer.from('short').toString('base64');
    expect(pinEncryptionConfigured()).toBe(false);
    expect(() => encryptPin('123456')).toThrow(/32 bytes/);
    process.env.PIN_ENCRYPTION_KEY = KEY;
    expect(() => decryptPin('123456')).toThrow(/format/);
    expect(() => decryptPin(null)).toThrow();
  });
});
