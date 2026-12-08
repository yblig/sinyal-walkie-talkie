// Web Push (iPhone home-screen app, Android Chrome, desktop) via a service worker.
import { Capacitor } from '@capacitor/core';
const API = location.hostname.endsWith('vercel.app') ? '/api/notify' : 'https://sinyal-walkie-talkie.vercel.app/api/notify';
const native = Capacitor.isNativePlatform();
let reg = null;
const openFns = new Set();
export const onOpenUrl = fn => { openFns.add(fn); return () => openFns.delete(fn); };

export const pushSupported = () => !native && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
export const pushPermission = () => (pushSupported() ? Notification.permission : 'unsupported');

export async function registerSW() {
  if (native || !('serviceWorker' in navigator)) return null;
  try {
    reg = await navigator.serviceWorker.register('sw.js');
    navigator.serviceWorker.addEventListener('message', e => { if (e.data?.type === 'open') openFns.forEach(f => f(e.data.url)); });
  } catch (e) { console.warn('sw', e?.message); }
  return reg;
}
export const swReady = () => (reg ? navigator.serviceWorker.ready : Promise.resolve(null));

function b64ToU8(s) { const p = '='.repeat((4 - (s.length % 4)) % 4); const b = atob((s + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(b, c => c.charCodeAt(0)); }

// Must be called from a tap (iOS rule). Returns the subscription JSON.
export async function enablePush() {
  if (!pushSupported()) throw new Error('UNSUPPORTED');
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw new Error('DENIED');
  const r = await navigator.serviceWorker.ready;
  const { key } = await (await fetch(API, { cache: 'no-store' })).json();
  let sub = await r.pushManager.getSubscription();
  if (sub) {
    const cur = sub.options?.applicationServerKey ? btoa(String.fromCharCode(...new Uint8Array(sub.options.applicationServerKey))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') : null;
    if (cur && cur !== key) { await sub.unsubscribe(); sub = null; }
  }
  if (!sub) sub = await r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToU8(key) });
  const j = sub.toJSON();
  return { endpoint: j.endpoint, keys: j.keys };
}

export async function sendPush(subs, msg) {
  if (!subs.length) return;
  try { await fetch(API, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ subs, ...msg }) }); } catch { /* offline */ }
}
