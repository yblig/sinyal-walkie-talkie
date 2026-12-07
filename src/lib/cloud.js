// Client for /api/kv: durable copies of encrypted group data (meta, floor plans, roster).
// Optional: if the store isn't set up (501) or unreachable, everything still works over MQTT.
import { b64u } from './crypto.js';

const q = new URLSearchParams(location.search).get('cloud');
const BASE = q || (location.hostname.endsWith('vercel.app') ? '/api/kv' : 'https://sinyal-walkie-talkie.vercel.app/api/kv');
let disabled = false;
export const cloudEnabled = () => !disabled;

async function req(url, opts) {
  if (disabled) return null;
  try {
    const r = await fetch(url, { ...opts, cache: 'no-store' });
    if (r.status === 501) { disabled = true; return null; }
    return r;
  } catch { return null; }
}

export async function cloudGet(k) {
  const r = await req(`${BASE}?k=${encodeURIComponent(k)}`);
  if (!r || !r.ok) return null;
  return new Uint8Array(await r.arrayBuffer());
}

export async function cloudPut(k, bytes) {
  const r = await req(`${BASE}?k=${encodeURIComponent(k)}`, { method: 'PUT', headers: { 'content-type': 'application/octet-stream' }, body: bytes });
  return !!(r && r.ok);
}

export async function cloudList(prefix) {
  const r = await req(`${BASE}?list=1&k=${encodeURIComponent(prefix)}`);
  if (!r || !r.ok) return [];
  try { return (await r.json()).map(x => ({ k: x.k, bytes: b64u.dec(x.d.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')) })); } catch { return []; }
}
