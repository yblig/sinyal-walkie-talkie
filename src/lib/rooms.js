// Indoor room detection from Wi-Fi signal fingerprints (RSSI kNN) on self-drawn floor plans.
import { Capacitor, registerPlugin } from '@capacitor/core';
import { S, set } from '../store.js';
import { randId } from './crypto.js';

const WifiScan = registerPlugin('WifiScan');
export const ROOM_TYPES = {
  kamar: { label: 'Kamar', color: '#b678ff', icon: 'BedDouble' },
  tamu: { label: 'Ruang Tamu', color: '#35d0ff', icon: 'Sofa' },
  keluarga: { label: 'Ruang Keluarga', color: '#2ec4b6', icon: 'Tv' },
  dapur: { label: 'Dapur', color: '#ff7a1a', icon: 'CookingPot' },
  makan: { label: 'Ruang Makan', color: '#ffd23f', icon: 'Utensils' },
  mandi: { label: 'Kamar Mandi', color: '#4da3ff', icon: 'Bath' },
  kerja: { label: 'Ruang Kerja', color: '#3ddc84', icon: 'Laptop' },
  teras: { label: 'Teras', color: '#8bc34a', icon: 'Trees' },
  garasi: { label: 'Garasi', color: '#9aa5a0', icon: 'Car' },
  lain: { label: 'Lainnya', color: '#ff4d8d', icon: 'DoorOpen' }
};

export const wifiAvailable = () => Capacitor.isNativePlatform() || !!window.__mockWifi;

export async function scanWifi(fresh = true) {
  if (window.__mockWifi) return { aps: { ...window.__mockWifi() }, fresh: true, wifiOn: true };
  if (!Capacitor.isNativePlatform()) throw new Error('NATIVE_ONLY');
  const r = await WifiScan.scan({ fresh });
  const aps = {};
  for (const ap of r.results || []) if (ap.bssid && ap.level > -92) aps[ap.bssid.toLowerCase()] = ap.level;
  return { aps, fresh: r.fresh, wifiOn: r.wifiOn };
}

const MISSING = -95;
function sampleDist(a, b) {
  let sum = 0, n = 0, common = 0;
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const k of keys) {
    const x = a[k] ?? MISSING, y = b[k] ?? MISSING;
    if (a[k] != null && b[k] != null) common++;
    // strong APs matter more than faint ones (faint readings are noisy)
    const w = Math.max(x, y) > -65 ? 1.6 : Math.max(x, y) > -78 ? 1.1 : 0.6;
    sum += w * (x - y) * (x - y); n += w;
  }
  return { d: n ? Math.sqrt(sum / n) : 99, common };
}

export function roomsWithSamples() {
  const out = [];
  for (const p of Object.values(S().plans)) for (const r of p.rooms || []) if (r.samples?.length) out.push({ plan: p, room: r });
  return out;
}

// Weighted kNN over every fingerprint sample of every room.
export function classify(aps) {
  const all = [];
  for (const { plan, room } of roomsWithSamples()) {
    for (const smp of room.samples) {
      const r = sampleDist(smp.aps, aps);
      if (r.common >= 2 || (r.common >= 1 && Object.keys(aps).length <= 2)) all.push({ plan, room, d: r.d });
    }
  }
  if (!all.length) return null;
  all.sort((a, b) => a.d - b.d);
  const near = all.slice(0, 7);
  if (near[0].d > 18) return { none: true, best: near[0] };
  const votes = new Map();
  let total = 0;
  for (const x of near) {
    const w = 1 / (x.d * x.d + 4);
    total += w;
    const v = votes.get(x.room.id) || { ...x, w: 0 };
    v.w += w;
    votes.set(x.room.id, v);
  }
  const ranked = [...votes.values()].sort((a, b) => b.w - a.w);
  const best = ranked[0];
  const conf = best.w / total;
  const out = { planId: best.plan.id, roomId: best.room.id, name: best.room.name, type: best.room.type, conf: Math.round(conf * 100) / 100, d: near[0].d,
    alt: ranked[1] ? { roomId: ranked[1].room.id, name: ranked[1].room.name } : null };
  if (conf < 0.5) return { ...out, none: true, unsure: true };
  return out;
}

let history = [];
let lastScan = null;
export const getLastScan = () => lastScan;
let loop = null;
let busy = false;

export async function detectOnce() {
  if (busy || !wifiAvailable() || !roomsWithSamples().length) return null;
  busy = true;
  try {
    const { aps } = await scanWifi(true);
    const c = classify(aps);
    lastScan = aps;
    history = [...history, c && !c.none ? c.roomId : null].slice(-3);
    const counts = {};
    history.forEach(id => { counts[id] = (counts[id] || 0) + 1; });
    const [winId] = Object.entries(counts).sort((a, b) => b[1] - a[1])[0] || [];
    let detected = null;
    if (c && !c.none && (winId === c.roomId || history.length < 2)) detected = { ...c, ts: Date.now() };
    else if (winId && winId !== 'null') {
      const prev = S().myRoom.detected;
      if (prev && prev.roomId === winId) detected = { ...prev, ts: Date.now() };
    }
    set({ myRoom: { ...S().myRoom, detected, guess: c && c.unsure ? { ...c, ts: Date.now() } : null, lastDetect: Date.now() } });
    return c;
  } catch (e) {
    console.warn('detect', e?.message || e);
    return null;
  } finally { busy = false; }
}

export function startRoomLoop() {
  if (loop) return;
  detectOnce();
  loop = setInterval(() => { if (!document.hidden && S().settings.roomDetect) detectOnce(); }, 30000);
}
export function stopRoomLoop() { clearInterval(loop); loop = null; }

// Record fingerprint samples for a room while the user stands in it.
export async function recordRoom(onProgress) {
  const samples = [];
  let last = '';
  for (let i = 0; i < 3; i++) {
    onProgress?.(i / 3);
    const { aps, wifiOn } = await scanWifi(true);
    if (!wifiOn && !Object.keys(aps).length) throw new Error('WIFI_OFF');
    const sig = JSON.stringify(aps);
    if (sig !== last && Object.keys(aps).length) samples.push({ id: randId(4), by: S().profile?.uid, ts: Date.now(), aps });
    last = sig;
    if (i < 2) await new Promise(r => setTimeout(r, 3500));
  }
  onProgress?.(1);
  if (!samples.length) throw new Error('NO_AP');
  return samples;
}

export function roomStats(room) {
  const aps = new Set();
  (room.samples || []).forEach(s => Object.keys(s.aps).forEach(k => aps.add(k)));
  return { samples: room.samples?.length || 0, aps: aps.size };
}

// ---------------------------------------------------------------- teach (one-tap correction)
// Adds the current Wi-Fi fingerprint to the room the user says they are in.
export async function teachCurrent() {
  let aps = null;
  try { aps = (await scanWifi(true)).aps; } catch { aps = lastScan; }
  if (!aps || !Object.keys(aps).length) aps = lastScan;
  if (!aps || !Object.keys(aps).length) throw new Error('NO_AP');
  return { id: randId(4), by: S().profile?.uid, ts: Date.now(), aps, taught: true };
}
export function resetHistory() { history = []; }

// ---------------------------------------------------------------- walk-to-measure
// Step counter from the accelerometer + Wi-Fi sampling while the user walks along the walls.
export function startWalk({ onUpdate } = {}) {
  const segments = [];
  let steps = 0, segStart = 0, lp = 9.81, armed = false, lastStep = 0, base = 9.81;
  const samples = [];
  const sigs = new Set();
  const stride = S().settings.stride || 0.68;
  const emit = () => onUpdate?.({ steps, segSteps: steps - segStart, segM: (steps - segStart) * stride, segments: [...segments], samples: samples.length, aps: new Set(samples.flatMap(x => Object.keys(x.aps))).size });
  const onMotion = e => {
    const a = e.accelerationIncludingGravity;
    if (!a || a.x == null) return;
    const m = Math.sqrt(a.x * a.x + a.y * a.y + a.z * a.z);
    base = base * 0.98 + m * 0.02;          // slow average = gravity
    lp = lp * 0.75 + m * 0.25;              // smoothed signal
    const now = performance.now();
    if (!armed && lp > base + 1.1) armed = true;
    else if (armed && lp < base + 0.2) {
      armed = false;
      if (now - lastStep > 280) { lastStep = now; steps++; emit(); }
    }
  };
  window.addEventListener('devicemotion', onMotion);
  const addSample = aps => {
    if (!aps || Object.keys(aps).length === 0) return;
    const sig = JSON.stringify(aps);
    if (sigs.has(sig)) return;
    sigs.add(sig);
    samples.push({ id: randId(4), by: S().profile?.uid, ts: Date.now(), aps });
    emit();
  };
  let n = 0;
  const poll = setInterval(async () => {
    n++;
    try { addSample((await scanWifi(n % 4 === 1)).aps); } catch { /* not available */ }
  }, 2000);
  scanWifi(true).then(r => addSample(r.aps)).catch(() => {});
  // test hook: simulate steps in the browser
  window.__walkStep = (k = 1) => { steps += k; emit(); };
  emit();
  return {
    corner() { segments.push(+((steps - segStart) * stride).toFixed(1)); segStart = steps; emit(); return segments; },
    stop() {
      window.removeEventListener('devicemotion', onMotion);
      clearInterval(poll);
      if (steps > segStart) segments.push(+((steps - segStart) * stride).toFixed(1));
      return { segments: [...segments], samples, steps };
    },
    cancel() { window.removeEventListener('devicemotion', onMotion); clearInterval(poll); }
  };
}

// Place a new w×h room next to the existing ones (rows ~12 m wide).
export function placeRoom(rooms, w, h) {
  if (!rooms.length) return { x: 0, y: 0 };
  const rowY = Math.max(...rooms.map(r => r.y));
  const row = rooms.filter(r => r.y === rowY);
  const endX = Math.max(...row.map(r => r.x + r.w));
  if (endX + w <= 12.5) return { x: endX, y: rowY };
  return { x: 0, y: Math.max(...rooms.map(r => r.y + r.h)) };
}
