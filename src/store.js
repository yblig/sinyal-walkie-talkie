import { create } from 'zustand';
import { useShallow } from 'zustand/react/shallow';
import { storage } from './lib/storage.js';

export const COLORS = ['#ff7a1a', '#3ddc84', '#35d0ff', '#b678ff', '#ff4d8d', '#ffd23f', '#2ec4b6', '#ff5f45'];

export const DEFAULT_SETTINGS = {
  autoplay: true,
  pttMode: 'hold',        // 'hold' | 'tap'
  shareLocation: true,
  highAccuracy: true,
  roomDetect: true,
  theme: 'dark',          // 'dark' | 'light' | 'system'
  broker: 'emqx',
  customBroker: '',
  countryCode: '62',
  notif: true,
  sfx: true,
  haptics: true,
  beeps: true,
  stride: 0.68,
  background: true,
  tts: false,          // read text messages aloud
  announce: false,     // say the sender's name before a voice clip
  radioFx: false,      // walkie-talkie band-pass on playback
  speed: 1,
  quiet: false, quietFrom: 22, quietTo: 6,
  simple: false,       // big-button mode
  textSize: 1,
  shakeSos: false,
  tone: 'incoming', accent: 'orange', nightRed: false, volPtt: false, dataSaver: false,
  med: null, medShare: true, emergency: [], reminders: {}
};

const PERSIST = ['safeTimer', 'board', 'profile', 'identity', 'groups', 'members', 'messages', 'settings', 'contacts', 'invites', 'plans', 'myRoom', 'onboarded'];

export const useStore = create(() => ({
  onboarded: false,
  profile: null,            // { uid, name, phone, color, phoneHash }
  identity: null,           // { pub, priv }
  groups: {},               // gid -> { gid, key, name, color, createdBy, createdAt, joinedAt, unread, lastTs, lastText }
  members: {},              // gid -> uid -> member card
  pres: {},                 // uid -> { online, ts }
  messages: {},             // gid -> [meta]
  plans: {},                // planId -> { id, gid, name, rooms: [...], updatedAt, by }
  myRoom: { mode: 'auto', manual: null, detected: null }, // detected/manual: { planId, roomId, name, conf, ts }
  settings: { ...DEFAULT_SETTINGS },
  contacts: { synced: false, syncedAt: 0, list: [], found: {} },
  invites: [],
  myLoc: null,              // { lat, lng, acc, ts, heading, speed }
  locStatus: 'off',         // off | waiting | ok | denied | error
  conn: 'offline',
  playing: null,            // { id, gid, progress }
  rx: null,                 // { gid, uid, name } currently speaking (playback)
  tx: false,
  toasts: [],
  battery: null,
  alert: null,              // incoming SOS { gid, m }
  rollcall: null,           // open roll call prompt { gid, id, name }
  sosLocal: false,          // my SOS countdown overlay
  safeTimer: null           // { until, note, gid } auto-SOS unless confirmed
}));

export const S = () => useStore.getState();
export const set = (partial) => useStore.setState(partial);

export function loadPersisted() {
  const s = {};
  for (const k of PERSIST) { const v = storage.get('st:' + k, undefined); if (v !== undefined && v !== null) s[k] = v; }
  s.settings = { ...DEFAULT_SETTINGS, ...(s.settings || {}) };
  useStore.setState(s);
}

let timer = null;
const dirty = new Set();
useStore.subscribe((state, prev) => {
  for (const k of PERSIST) if (state[k] !== prev[k]) dirty.add(k);
  if (!dirty.size || timer) return;
  timer = setTimeout(() => {
    timer = null;
    const st = useStore.getState();
    for (const k of dirty) storage.set('st:' + k, st[k]);
    dirty.clear();
  }, 400);
});

// ---- helpers
let toastId = 0;
export function toast(text, kind = 'info', ms = 2600) {
  const id = ++toastId;
  set({ toasts: [...S().toasts, { id, text, kind }] });
  setTimeout(() => set({ toasts: S().toasts.filter(t => t.id !== id) }), ms);
}

export function patchGroup(gid, patch) {
  const g = S().groups[gid];
  if (!g) return;
  set({ groups: { ...S().groups, [gid]: { ...g, ...patch } } });
}

export function setMember(gid, uid, card) {
  const m = S().members;
  const gm = { ...(m[gid] || {}) };
  if (card) gm[uid] = card; else delete gm[uid];
  set({ members: { ...m, [gid]: gm } });
}

export function addMessage(gid, msg) {
  const all = S().messages;
  const list = all[gid] || [];
  if (list.some(x => x.id === msg.id)) return false;
  const next = [...list, msg].sort((a, b) => a.ts - b.ts).slice(-150);
  set({ messages: { ...all, [gid]: next } });
  return true;
}

export function patchMessage(gid, id, patch) {
  const all = S().messages;
  const list = all[gid];
  if (!list) return;
  set({ messages: { ...all, [gid]: list.map(m => (m.id === id ? { ...m, ...patch } : m)) } });
}

export function setSetting(k, v) { set({ settings: { ...S().settings, [k]: v } }); }

export function isOnline(uid, card) {
  const p = S().pres[uid];
  if (uid === S().profile?.uid) return S().conn === 'online';
  if (p && p.online === false && p.ts >= (card?.ts || 0) - 2000) return false;
  if (card?.cloud) return !!(p && p.online && Date.now() - p.ts < 10 * 60000);
  return !!card && Date.now() - card.ts < 75000;
}

export function myCurrentRoom() {
  const r = S().myRoom;
  if (!S().settings.roomDetect) return null;
  if (r.mode === 'manual') return r.manual;
  return r.detected && Date.now() - r.detected.ts < 3 * 60000 ? r.detected : null;
}

export const EMPTY = Object.freeze({});
export const EMPTY_A = Object.freeze([]);
// selector returning a derived array/object: shallow-compare to avoid render loops
export const useShallow2 = sel => useStore(useShallow(sel));
