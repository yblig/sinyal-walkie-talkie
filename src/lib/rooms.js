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

const MISSING = -100;
function sampleDist(a, b) {
  let sum = 0, n = 0, common = 0;
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const k of keys) {
    const x = a[k] ?? MISSING, y = b[k] ?? MISSING;
    if (a[k] != null && b[k] != null) common++;
    // strong APs matter more than faint ones
    const w = Math.max(x, y) > -70 ? 1.4 : 1;
    sum += w * (x - y) * (x - y); n += w;
  }
  return { d: n ? Math.sqrt(sum / n) : 99, common };
}

export function roomsWithSamples() {
  const out = [];
  for (const p of Object.values(S().plans)) for (const r of p.rooms || []) if (r.samples?.length) out.push({ plan: p, room: r });
  return out;
}

export function classify(aps) {
  const scored = [];
  for (const { plan, room } of roomsWithSamples()) {
    const ds = room.samples.map(s => sampleDist(s.aps, aps)).filter(x => x.common >= 2).map(x => x.d).sort((a, b) => a - b);
    if (!ds.length) continue;
    const k = ds.slice(0, 2);
    scored.push({ plan, room, d: k.reduce((s, x) => s + x, 0) / k.length });
  }
  scored.sort((a, b) => a.d - b.d);
  if (!scored.length) return null;
  const best = scored[0], second = scored[1];
  if (best.d > 16) return { none: true, best };
  const margin = second ? (second.d - best.d) / Math.max(1, second.d) : 0.6;
  const conf = Math.max(0.15, Math.min(0.99, (1 - best.d / 18) * 0.6 + margin * 0.9));
  return { planId: best.plan.id, roomId: best.room.id, name: best.room.name, type: best.room.type, conf: Math.round(conf * 100) / 100, d: best.d };
}

let history = [];
let loop = null;
let busy = false;

export async function detectOnce() {
  if (busy || !wifiAvailable() || !roomsWithSamples().length) return null;
  busy = true;
  try {
    const { aps } = await scanWifi(true);
    const c = classify(aps);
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
    set({ myRoom: { ...S().myRoom, detected } });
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
