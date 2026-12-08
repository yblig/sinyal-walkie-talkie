// High-accuracy GPS with smoothing. Uses the fused provider on Android (Capacitor
// Geolocation) and navigator.geolocation in browsers.
import { Capacitor } from '@capacitor/core';
import { Geolocation } from '@capacitor/geolocation';
import { S, set } from '../store.js';
import { storage } from './storage.js';

// ---- breadcrumb trail: recorded even without internet, shared when signal is back
const TRAIL_MS = 12 * 3600 * 1000;
let track = storage.get('track', []);          // [[lat, lng, ts, acc]]
let trackSaveT = null;
function addTrack(s) {
  if (s.acc > 60) return;
  const last = track[track.length - 1];
  if (last && distM({ lat: last[0], lng: last[1] }, s) < Math.max(12, s.acc) && s.ts - last[2] < 120000) return;
  track.push([+s.lat.toFixed(6), +s.lng.toFixed(6), s.ts, Math.round(s.acc)]);
  const cut = Date.now() - TRAIL_MS;
  track = track.filter(p => p[2] > cut).slice(-600);
  clearTimeout(trackSaveT);
  trackSaveT = setTimeout(() => storage.set('track', track), 1500);
}
export function getTrail(n = 40) {
  const cut = Date.now() - TRAIL_MS;
  const t = track.filter(p => p[2] > cut);
  if (t.length <= n) return t.map(p => [p[0], p[1], p[2]]);
  const out = [];
  for (let i = 0; i < n; i++) { const p = t[Math.round((i / (n - 1)) * (t.length - 1))]; out.push([p[0], p[1], p[2]]); }
  return out;
}
export function clearTrail() { track = []; storage.set('track', []); }

let watchId = null;
let recent = [];        // raw fixes { lat, lng, acc, ts }
let listeners = new Set();
export const onLocation = fn => { listeners.add(fn); return () => listeners.delete(fn); };

export function distM(a, b) {
  if (!a || !b) return Infinity;
  const R = 6371000, r = Math.PI / 180;
  const dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}

export function fmtDist(m) {
  if (!isFinite(m)) return '';
  if (m < 1000) return `${Math.round(m)} m`;
  return `${(m / 1000).toFixed(m < 10000 ? 1 : 0)} km`;
}

// Weighted average of fixes from the last 20 s that agree with the newest fix.
// Inverse-variance weights make a good fix dominate; standing still converges to a few metres.
function smooth(fix) {
  const now = fix.ts;
  recent = recent.filter(f => now - f.ts < 20000);
  // drop garbage if we recently had something much better
  const best = recent.reduce((m, f) => Math.min(m, f.acc), Infinity);
  if (fix.acc > 150 && best < 50) return null;
  recent.push(fix);
  const near = recent.filter(f => distM(f, fix) < Math.max(fix.acc, f.acc) * 1.5 + 5);
  if (fix.speed > 1.5 || near.length < 2) { recent = [fix]; return fix; }
  let wl = 0, sl = 0, sg = 0;
  for (const f of near) { const w = 1 / (f.acc * f.acc); wl += w; sl += f.lat * w; sg += f.lng * w; }
  const acc = Math.max(1.5, Math.sqrt(1 / wl));
  return { ...fix, lat: sl / wl, lng: sg / wl, acc: Math.round(acc * 10) / 10, rawAcc: fix.acc };
}

function handle(pos) {
  const c = pos.coords;
  const fix = { lat: c.latitude, lng: c.longitude, acc: c.accuracy || 50, ts: pos.timestamp || Date.now(),
    heading: c.heading ?? null, speed: c.speed ?? 0, alt: c.altitude ?? null };
  const s = smooth(fix);
  if (!s) return;
  set({ myLoc: s, locStatus: 'ok' });
  addTrack(s);
  listeners.forEach(f => f(s));
}

export async function requestLocationPermission() {
  if (!Capacitor.isNativePlatform()) return true;
  try {
    const p = await Geolocation.checkPermissions();
    if (p.location === 'granted') return true;
    const r = await Geolocation.requestPermissions({ permissions: ['location'] });
    return r.location === 'granted' || r.coarseLocation === 'granted';
  } catch { return false; }
}

export async function startLocation() {
  if (watchId !== null) return;
  if (!S().settings.shareLocation) return;
  set({ locStatus: 'waiting' });
  const ok = await requestLocationPermission();
  if (!ok) { set({ locStatus: 'denied' }); return; }
  try {
    watchId = await Geolocation.watchPosition({
      enableHighAccuracy: S().settings.highAccuracy, timeout: 20000, maximumAge: 0,
      minimumUpdateInterval: 1000, interval: 2500
    }, (pos, err) => {
      if (err) { console.warn('geo', err); if (/denied|permission/i.test(err.message || '')) set({ locStatus: 'denied' }); return; }
      if (pos) handle(pos);
    });
  } catch (e) {
    console.warn('watch failed', e);
    set({ locStatus: 'error' });
  }
}

export async function stopLocation() {
  if (watchId !== null) { try { await Geolocation.clearWatch({ id: watchId }); } catch { /* ignore */ } }
  watchId = null;
  recent = [];
  set({ locStatus: 'off' });
}

export async function restartLocation() { await stopLocation(); await startLocation(); }

export async function initBattery() {
  try {
    const b = await navigator.getBattery?.();
    if (!b) return;
    const up = () => set({ battery: { level: Math.round(b.level * 100), charging: b.charging } });
    up();
    b.addEventListener('levelchange', up);
    b.addEventListener('chargingchange', up);
  } catch { /* unsupported */ }
}

export function fmtCoord(lat, lng) { return `${lat.toFixed(5)}, ${lng.toFixed(5)}`; }
export function mapsLink(lat, lng) { return `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`; }

export function timeAgo(ts) {
  const s = Math.max(0, (Date.now() - ts) / 1000);
  if (s < 45) return 'baru saja';
  if (s < 3600) return `${Math.round(s / 60)} mnt lalu`;
  if (s < 86400) return `${Math.round(s / 3600)} jam lalu`;
  return `${Math.round(s / 86400)} hari lalu`;
}

export function moveLabel(loc) {
  if (!loc || loc.speed == null || Date.now() - loc.ts > 5 * 60000) return null;
  const v = loc.speed;
  if (v < 0.6) return { t: 'Diam', i: '🧍' };
  if (v < 2.3) return { t: 'Jalan kaki', i: '🚶' };
  if (v < 6) return { t: 'Lari / sepeda', i: '🚴' };
  return { t: `Naik kendaraan · ${Math.round(v * 3.6)} km/j`, i: '🚗' };
}
export function bearing(a, b) {
  const r = Math.PI / 180;
  const y = Math.sin((b.lng - a.lng) * r) * Math.cos(b.lat * r);
  const x = Math.cos(a.lat * r) * Math.sin(b.lat * r) - Math.sin(a.lat * r) * Math.cos(b.lat * r) * Math.cos((b.lng - a.lng) * r);
  return (Math.atan2(y, x) / r + 360) % 360;
}
export function shareLocationText(name, loc) {
  return `Lokasi ${name}: ${loc.lat.toFixed(6)}, ${loc.lng.toFixed(6)} (±${Math.round(loc.acc)} m)\nhttps://maps.google.com/?q=${loc.lat.toFixed(6)},${loc.lng.toFixed(6)}`;
}

// distance walked/driven today (from the breadcrumb trail)
export function trailDistance(points, since = new Date().setHours(0, 0, 0, 0)) {
  let d = 0, prev = null;
  for (const p of points || []) {
    if (p[2] < since) continue;
    const cur = { lat: p[0], lng: p[1] };
    if (prev) { const s = distM(prev, cur); if (s < 2000) d += s; }
    prev = cur;
  }
  return d;
}
export const todayDistance = () => trailDistance(track.map(p => [p[0], p[1], p[2]]));
