// Mirror of ourmap/build.py: PBKDF2-SHA256(normalized passphrase, salt) -> AES-256-GCM key.
// Encrypted files are: 12-byte IV || ciphertext+tag.

const te = new TextEncoder();

export const normalize = (p) => p.normalize('NFC').trim().toLowerCase().replace(/\s+/g, ' ');

export async function deriveRawKey(passphrase, kdf) {
  const base = await crypto.subtle.importKey('raw', te.encode(normalize(passphrase)), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: kdf.hash || 'SHA-256', salt: te.encode(kdf.salt), iterations: kdf.iterations },
    base, 256);
  return new Uint8Array(bits);
}

export const importKey = (raw) => crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['decrypt']);

export async function decrypt(key, buf) {
  const b = new Uint8Array(buf);
  return crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.subarray(0, 12) }, key, b.subarray(12));
}

export const toB64 = (u8) => btoa(String.fromCharCode(...u8));
export const fromB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
