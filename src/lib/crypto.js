// End-to-end crypto helpers (WebCrypto). Group payloads: AES-256-GCM with the group key.
// Invites: ECDH P-256 between identities. Directory: AES key derived from the phone number.
const te = new TextEncoder();
const td = new TextDecoder();
const subtle = globalThis.crypto.subtle;

export const b64u = {
  enc(bytes) {
    let s = '';
    const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  },
  dec(str) {
    const s = str.replace(/-/g, '+').replace(/_/g, '/');
    const bin = atob(s + '==='.slice((s.length + 3) % 4));
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
};

export function randBytes(n) { return crypto.getRandomValues(new Uint8Array(n)); }
export function randId(n = 8) { return Array.from(randBytes(n), b => b.toString(16).padStart(2, '0')).join(''); }

export async function sha256hex(str) {
  const h = new Uint8Array(await subtle.digest('SHA-256', te.encode(str)));
  return Array.from(h, b => b.toString(16).padStart(2, '0')).join('');
}

const keyCache = new Map();
export async function aesKeyFromRaw(raw) {
  const id = typeof raw === 'string' ? raw : b64u.enc(raw);
  if (keyCache.has(id)) return keyCache.get(id);
  const bytes = typeof raw === 'string' ? b64u.dec(raw) : raw;
  const k = await subtle.importKey('raw', bytes, 'AES-GCM', false, ['encrypt', 'decrypt']);
  keyCache.set(id, k);
  return k;
}

export async function seal(key, obj) {
  const iv = randBytes(12);
  const ct = new Uint8Array(await subtle.encrypt({ name: 'AES-GCM', iv }, key, te.encode(JSON.stringify(obj))));
  const out = new Uint8Array(13 + ct.length);
  out[0] = 1; out.set(iv, 1); out.set(ct, 13);
  return out;
}

export async function unseal(key, bytes) {
  try {
    if (!bytes || bytes.length < 14 || bytes[0] !== 1) return null;
    const pt = await subtle.decrypt({ name: 'AES-GCM', iv: bytes.subarray(1, 13) }, key, bytes.subarray(13));
    return JSON.parse(td.decode(pt));
  } catch { return null; }
}

// ---- groups
export function newGroupKey() { return b64u.enc(randBytes(32)); }
export async function groupIdFromKey(keyB64) { return (await sha256hex('sinyal-gid:' + keyB64)).slice(0, 24); }
export function inviteCode(keyB64) { return 'SNY-' + keyB64; }
export function parseInviteCode(text) {
  const m = String(text || '').match(/SNY-([A-Za-z0-9_-]{43})/);
  return m ? m[1] : null;
}

// ---- directory (phone number based)
export async function phoneHash(phone) { return (await sha256hex('sinyal-dir:' + phone)).slice(0, 32); }
export async function dirKey(phone) {
  const raw = new Uint8Array(await subtle.digest('SHA-256', te.encode('sinyal-dirkey:' + phone)));
  return aesKeyFromRaw(raw);
}

// ---- identity (ECDH)
export async function newIdentity() {
  const kp = await subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveKey']);
  const pub = await subtle.exportKey('jwk', kp.publicKey);
  const priv = await subtle.exportKey('jwk', kp.privateKey);
  return { pub: { kty: pub.kty, crv: pub.crv, x: pub.x, y: pub.y }, priv };
}

export async function sharedKey(privJwk, pubJwk) {
  const priv = await subtle.importKey('jwk', privJwk, { name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveKey']);
  const pub = await subtle.importKey('jwk', { ...pubJwk, ext: true }, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  return subtle.deriveKey({ name: 'ECDH', public: pub }, priv, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

export const json = {
  enc(obj) { return te.encode(JSON.stringify(obj)); },
  dec(bytes) { try { return JSON.parse(td.decode(bytes)); } catch { return null; } }
};

export async function blobToB64(blob) { return b64u.enc(new Uint8Array(await blob.arrayBuffer())); }
export function b64ToBlob(b64, mime) { return new Blob([b64u.dec(b64)], { type: mime || 'audio/webm' }); }
