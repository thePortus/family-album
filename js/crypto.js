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

export const importKey = (raw) => crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);

export async function decrypt(key, buf) {
  const b = new Uint8Array(buf);
  return crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.subarray(0, 12) }, key, b.subarray(12));
}

export async function encrypt(key, data) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, data));
  const out = new Uint8Array(12 + ct.length);
  out.set(iv); out.set(ct, 12);
  return out;
}

export function toB64(u8) {
  let s = ''; // in pieces: spreading a long array overflows the call stack
  for (let i = 0; i < u8.length; i += 8192) s += String.fromCharCode(...u8.subarray(i, i + 8192));
  return btoa(s);
}
export const fromB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
