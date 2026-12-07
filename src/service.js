// Sinyal protocol: groups, members, voice messages, floor plans, directory, invites.
import { net, BROKERS, PREFIX as P } from './lib/net.js';
import * as C from './lib/crypto.js';
import { S, set, toast, patchGroup, setMember, addMessage, patchMessage, myCurrentRoom, useStore } from './store.js';
import { voiceStore, player } from './lib/voice.js';
import { sfx, buzz } from './lib/sfx.js';
import { notify } from './lib/device.js';
import { distM, onLocation, getTrail } from './lib/location.js';
import { cloudGet, cloudPut, cloudList } from './lib/cloud.js';

const TTL = 24 * 3600 * 1000;
const T = {
  dir: h => `${P}/dir/${h}`,
  inbox: uid => `${P}/inbox/${uid}`,
  pres: uid => `${P}/pres/${uid}`,
  meta: gid => `${P}/g/${gid}/meta`,
  mem: (gid, uid) => `${P}/g/${gid}/mem/${uid}`,
  msg: (gid, id) => `${P}/g/${gid}/msg/${id}`,
  plan: (gid, id) => `${P}/g/${gid}/plan/${id}`,
  part: (gid, id, i) => `${P}/g/${gid}/part/${id}/${i}`,
  sync: gid => `${P}/g/${gid}/sync`
};
const CHUNK = 36000; // bytes of base64 audio per MQTT message (public brokers drop ~100KB+)

const keys = new Map();          // gid -> CryptoKey
const syncUntil = new Map();     // gid -> ts (suppress "joined" toasts during initial sync)
let heartbeat = null;
let lastPushLoc = null;
let lastPushAt = 0;
let started = false;
let activeGid = null;
export const setActiveGroup = gid => { activeGid = gid; if (gid) patchGroup(gid, { unread: 0 }); };

async function gkey(gid) {
  if (keys.has(gid)) return keys.get(gid);
  const g = S().groups[gid];
  if (!g) return null;
  const k = await C.aesKeyFromRaw(g.key);
  keys.set(gid, k);
  return k;
}

export function brokerUrl() {
  const q = new URLSearchParams(location.search).get('broker');
  if (q) return q;
  const st = S().settings;
  if (st.broker === 'custom' && st.customBroker) return st.customBroker;
  return (BROKERS[st.broker] || BROKERS.emqx).url;
}

// ------------------------------------------------------------------ startup
export async function startServices() {
  const me = S().profile;
  if (!me || started) return;
  started = true;
  net.onStatus(s => set({ conn: s }));
  net.onConnect(() => {
    net.publish(T.pres(me.uid), C.json.enc({ online: true, ts: Date.now() }), { retain: true });
    publishDirectory();
    for (const gid of Object.keys(S().groups)) { publishMeta(gid); publishMember(gid); requestSync(gid); pullCloud(gid); pushRosterCard(gid); }
  });

  net.subscribe(`${T.inbox(me.uid)}/+`, onInbox);
  for (const gid of Object.keys(S().groups)) await subscribeGroup(gid);

  net.connect(brokerUrl(), {
    clientId: `sny_${me.uid.slice(0, 10)}_${C.randId(3)}`,
    will: { topic: T.pres(me.uid), payload: C.json.enc({ online: false, ts: Date.now() }), retain: true, qos: 1 }
  });

  heartbeat = setInterval(() => {
    for (const gid of Object.keys(S().groups)) publishMember(gid);
    expireLocal();
  }, 20000);

  onLocation(loc => {
    const moved = distM(loc, lastPushLoc);
    const since = Date.now() - lastPushAt;
    if ((moved > Math.max(4, loc.acc * 0.6) && since > 3000) || since > 15000) pushAllMembers();
  });
  let lastRoom = null;
  useRoomWatch(r => { const id = r ? r.roomId + r.planId : null; if (id !== lastRoom) { lastRoom = id; pushAllMembers(); } });
  let lastBat = null;
  useBatteryWatch(b => { if (b && Math.abs((lastBat ?? -99) - b.level) >= 5) { lastBat = b.level; pushAllMembers(); } });
}

function useRoomWatch(fn) {
  useStore.subscribe((st, pv) => { if (st.myRoom !== pv.myRoom || st.settings.roomDetect !== pv.settings.roomDetect) fn(myCurrentRoom()); });
}
function useBatteryWatch(fn) {
  useStore.subscribe((st, pv) => { if (st.battery !== pv.battery) fn(st.battery); });
}

export function reconnect() {
  const me = S().profile;
  if (!me) return;
  net.connect(brokerUrl(), {
    clientId: `sny_${me.uid.slice(0, 10)}_${C.randId(3)}`,
    will: { topic: T.pres(me.uid), payload: C.json.enc({ online: false, ts: Date.now() }), retain: true, qos: 1 }
  });
}

export function goOffline() {
  const me = S().profile;
  if (me) net.publish(T.pres(me.uid), C.json.enc({ online: false, ts: Date.now() }), { retain: true });
}

function pushAllMembers() {
  lastPushAt = Date.now();
  lastPushLoc = S().myLoc;
  for (const gid of Object.keys(S().groups)) publishMember(gid);
}

// ------------------------------------------------------------------ directory
export async function publishDirectory() {
  const me = S().profile, id = S().identity;
  if (!me?.phone || !id) return;
  const k = await C.dirKey(me.phone);
  const body = await C.seal(k, { uid: me.uid, name: me.name, color: me.color, pub: id.pub, ts: Date.now() });
  net.publish(T.dir(me.phoneHash), body, { retain: true });
}

// Look up phone numbers; calls onFound(phone, entry) as entries arrive.
export async function lookupPhones(phones, onFound) {
  const map = {};
  const hashes = {};
  for (const ph of phones) {
    const h = await C.phoneHash(ph);
    hashes[h] = ph;
    map[T.dir(h)] = async (topic, payload) => {
      if (!payload?.length) return;
      const k = await C.dirKey(ph);
      const e = await C.unseal(k, payload);
      if (e?.uid && e.uid !== S().profile?.uid) onFound(ph, { ...e, phone: ph, hash: h });
    };
  }
  net.subscribeMany(map);
  return () => net.unsubscribeMany(Object.keys(map));
}

// ------------------------------------------------------------------ groups
async function subscribeGroup(gid) {
  syncUntil.set(gid, Date.now() + 5000);
  const k = await gkey(gid);
  if (!k) return;
  net.subscribeMany({
    [T.meta(gid)]: (t, p) => onMeta(gid, p),
    [`${P}/g/${gid}/mem/+`]: (t, p) => onMember(gid, t.split('/').pop(), p),
    [`${P}/g/${gid}/msg/+`]: (t, p, pk) => onMsg(gid, t, p, pk),
    [`${P}/g/${gid}/plan/+`]: (t, p) => onPlan(gid, t.split('/').pop(), p),
    [`${P}/g/${gid}/part/+/+`]: (t, p, pk) => onPart(gid, t, p, pk),
    [T.sync(gid)]: (t, p) => onSync(gid, p)
  });
  for (const uid of Object.keys(S().members[gid] || {})) watchPres(uid);
  requestSync(gid);
  pullCloud(gid);
}

// ---- peer sync: anyone online re-publishes what they know, so a group never
// depends on the broker keeping retained messages.
async function requestSync(gid) {
  const k = await gkey(gid);
  if (!k || !S().profile) return;
  net.publish(T.sync(gid), await C.seal(k, { type: 'sync', from: S().profile.uid, ts: Date.now() }), { qos: 0 });
}
const syncAnswered = new Map();
async function onSync(gid, payload) {
  if (!payload?.length) return;
  const k = await gkey(gid);
  const m = await C.unseal(k, payload);
  if (!m || m.from === S().profile?.uid) return;
  if (Date.now() - (syncAnswered.get(gid) || 0) < 4000) return;
  syncAnswered.set(gid, Date.now());
  setTimeout(() => {
    publishMeta(gid); publishMember(gid);
    for (const p of Object.values(S().plans)) if (p.gid === gid) publishPlan(p);
  }, 200 + Math.random() * 800);
}

function unsubscribeGroup(gid) {
  net.unsubscribeMany([T.meta(gid), `${P}/g/${gid}/mem/+`, `${P}/g/${gid}/msg/+`, `${P}/g/${gid}/plan/+`]);
}

export function channelNumber(gid) { return (parseInt(gid.slice(0, 4), 16) % 99) + 1; }
export function frequency(gid) {
  const n = parseInt(gid.slice(4, 8), 16) % 16;
  return (446.00625 + n * 0.0125).toFixed(5);
}

export async function createGroup(name, color) {
  const key = C.newGroupKey();
  const gid = await C.groupIdFromKey(key);
  const me = S().profile;
  const g = { gid, key, name: name.trim(), color, createdBy: me.uid, createdAt: Date.now(), joinedAt: Date.now(), unread: 0, lastTs: Date.now() };
  set({ groups: { ...S().groups, [gid]: g } });
  await subscribeGroup(gid);
  publishMeta(gid);           // don't wait: works offline, goes out when connected
  publishMember(gid);
  pushRosterCard(gid, true);
  return gid;
}

export async function publishMeta(gid) {
  const g = S().groups[gid], k = await gkey(gid);
  if (!g || !k) return;
  if (g.unknown) return; // we never learnt the real name yet
  const body = await C.seal(k, { name: g.name, color: g.color, createdBy: g.createdBy, createdAt: g.createdAt, ts: Date.now() });
  const ok = await net.publish(T.meta(gid), body, { retain: true });
  if (ok && S().groups[gid] && !S().groups[gid].synced) patchGroup(gid, { synced: true });
  const sig = g.name + '|' + g.color;
  if (S().groups[gid]?.cloudMeta !== sig && await cloudPut(`g/${gid}/meta`, body)) patchGroup(gid, { cloudMeta: sig });
  return ok;
}

export async function renameGroup(gid, name, color) {
  patchGroup(gid, { name, color });
  await publishMeta(gid);
}

// Join with an invite code. The key itself proves membership, so we join even if
// no one has answered yet; the name fills in when a member is online.
export async function joinWithKey(keyB64, hint = {}) {
  const gid = await C.groupIdFromKey(keyB64);
  if (S().groups[gid]) return { gid, already: true };
  const k = await C.aesKeyFromRaw(keyB64);
  keys.set(gid, k);
  const meta = await new Promise(resolve => {
    const topic = T.meta(gid);
    const tm = setTimeout(() => { net.unsubscribe(topic); resolve(null); }, 5000);
    net.subscribe(topic, async (t, p) => {
      const m = p?.length ? await C.unseal(k, p) : null;
      if (m) { clearTimeout(tm); net.unsubscribe(topic); resolve(m); }
    });
    // ask online members to re-send group info right away
    C.seal(k, { type: 'sync', from: S().profile.uid, ts: Date.now() }).then(b => net.publish(T.sync(gid), b, { qos: 0 }));
    // and check the durable store (works even when nobody is online)
    cloudGet(`g/${gid}/meta`).then(b => b && C.unseal(k, b)).then(m => { if (m) { clearTimeout(tm); net.unsubscribe(topic); resolve(m); } }).catch(() => {});
  });
  const m = meta || hint;
  const g = { gid, key: keyB64, name: m.name || 'Grup baru', color: m.color || '#ff7a1a', createdBy: m.createdBy, createdAt: m.createdAt || Date.now(), joinedAt: Date.now(), unread: 0, lastTs: Date.now(), unknown: !meta && !hint.name, synced: !!meta };
  set({ groups: { ...S().groups, [gid]: g } });
  await subscribeGroup(gid);
  publishMember(gid);
  pushRosterCard(gid, true);
  if (!meta) setTimeout(() => pullCloud(gid, true), 4000);
  return { gid, waiting: !meta };
}

export async function leaveGroup(gid) {
  const me = S().profile;
  await net.clear(T.mem(gid, me.uid));
  unsubscribeGroup(gid);
  keys.delete(gid);
  const { [gid]: _g, ...groups } = S().groups;
  const { [gid]: _m, ...members } = S().members;
  const { [gid]: msgs = [], ...messages } = S().messages;
  msgs.forEach(m => voiceStore.del(m.id));
  const plans = Object.fromEntries(Object.entries(S().plans).filter(([, p]) => p.gid !== gid));
  set({ groups, members, messages, plans });
}

function applyMeta(gid, m) {
  const g = S().groups[gid];
  if (g && (g.unknown || !g.synced || g.name !== m.name || g.color !== m.color)) patchGroup(gid, { name: m.name, color: m.color, createdBy: m.createdBy, createdAt: m.createdAt || g.createdAt, unknown: false, synced: true });
}
function onMeta(gid, payload) {
  if (!payload?.length) return;
  gkey(gid).then(k => C.unseal(k, payload)).then(m => { if (m) applyMeta(gid, m); });
}

// ------------------------------------------------------------------ members
export function myCard() {
  const me = S().profile, st = S().settings;
  const loc = st.shareLocation && S().myLoc && Date.now() - S().myLoc.ts < 10 * 60000 ? S().myLoc : null;
  const room = st.shareLocation ? myCurrentRoom() : null;
  return {
    uid: me.uid, name: me.name, color: me.color, phoneHash: me.phoneHash, phone: me.phone || null, ts: Date.now(),
    trail: st.shareLocation ? getTrail(40) : [],
    share: st.shareLocation,
    loc: loc ? { lat: +loc.lat.toFixed(7), lng: +loc.lng.toFixed(7), acc: loc.acc, ts: loc.ts, heading: loc.heading, speed: loc.speed } : null,
    room: room ? { planId: room.planId, roomId: room.roomId, name: room.name, type: room.type, conf: room.conf ?? 1, manual: S().myRoom.mode === 'manual', ts: room.ts || Date.now() } : null,
    bat: S().battery
  };
}

export async function publishMember(gid) {
  const me = S().profile, k = await gkey(gid);
  if (!me || !k) return;
  const card = myCard();
  const prev = S().members[gid]?.[me.uid];
  setMember(gid, me.uid, { ...card, joinedAt: prev?.joinedAt || Date.now() });
  const body = await C.seal(k, { ...card, joinedAt: prev?.joinedAt || Date.now() });
  net.publish(T.mem(gid, me.uid), body, { retain: true });
}

async function onMember(gid, uid, payload) {
  const me = S().profile;
  if (!payload?.length) {
    if (uid !== me.uid && S().members[gid]?.[uid]) {
      const name = S().members[gid][uid].name;
      setMember(gid, uid, null);
      if (Date.now() > (syncUntil.get(gid) || 0)) toast(`${name} keluar dari ${S().groups[gid]?.name || 'grup'}`);
    }
    return;
  }
  if (uid === me.uid) return;
  const k = await gkey(gid);
  const card = await C.unseal(k, payload);
  if (!card || card.uid !== uid) return;
  const isNew = !S().members[gid]?.[uid];
  setMember(gid, uid, card);
  watchPres(uid);
  if (isNew && Date.now() > (syncUntil.get(gid) || 0)) {
    sfx('join'); buzz('light');
    toast(`${card.name} gabung ke ${S().groups[gid]?.name}`, 'ok');
  }
}

const presWatched = new Set();
function watchPres(uid) {
  if (presWatched.has(uid) || uid === S().profile?.uid) return;
  presWatched.add(uid);
  net.subscribe(T.pres(uid), (t, p) => {
    const v = p?.length ? C.json.dec(p) : null;
    if (v) set({ pres: { ...S().pres, [uid]: v } });
  });
}

// ------------------------------------------------------------------ messages
export async function sendVoice(gid, { blob, dur, peaks, mime }) {
  const me = S().profile, k = await gkey(gid);
  const id = `${Date.now().toString(36)}${C.randId(3)}`;
  const audio = await C.blobToB64(blob);
  const msg = { id, from: me.uid, name: me.name, color: me.color, type: 'voice', dur: Math.round(dur * 10) / 10, peaks, mime, ts: Date.now() };
  await voiceStore.put(id, blob);
  addMessage(gid, { ...msg, heard: true, mine: true, status: 'sending' });
  patchGroup(gid, { lastTs: msg.ts, lastText: 'Kamu: pesan suara' });
  let ok;
  if (audio.length <= CHUNK) ok = await net.publish(T.msg(gid, id), await C.seal(k, { ...msg, audio }), { retain: true });
  else {
    const parts = Math.ceil(audio.length / CHUNK);
    const res = [];
    for (let i = 0; i < parts; i++) res.push(net.publish(T.part(gid, id, i), await C.seal(k, { id, i, d: audio.slice(i * CHUNK, (i + 1) * CHUNK) }), { retain: true }));
    ok = (await Promise.all(res)).every(Boolean) && await net.publish(T.msg(gid, id), await C.seal(k, { ...msg, parts }), { retain: true });
  }
  patchMessage(gid, id, { status: ok ? 'sent' : 'failed' });
  return ok;
}

export async function sendPing(gid, kind = 'ping') {
  const me = S().profile, k = await gkey(gid);
  const id = `${Date.now().toString(36)}${C.randId(3)}`;
  const msg = { id, from: me.uid, name: me.name, color: me.color, type: kind, ts: Date.now() };
  addMessage(gid, { ...msg, mine: true, heard: true });
  patchGroup(gid, { lastTs: msg.ts, lastText: kind === 'sos' ? 'Kamu: SOS!' : 'Kamu: panggil semua' });
  await net.publish(T.msg(gid, id), await C.seal(k, msg), { retain: true });
}

const partBuf = new Map();   // id -> { parts: [], n, header, packet, topic }
async function onPart(gid, topic, payload, packet) {
  if (!payload?.length) return;
  const k = await gkey(gid);
  const p = await C.unseal(k, payload);
  if (!p) return;
  const e = partBuf.get(p.id) || { parts: [] };
  e.parts[p.i] = p.d;
  e.gid = gid;
  partBuf.set(p.id, e);
  if (e.header) tryAssemble(p.id);
}
function tryAssemble(id) {
  const e = partBuf.get(id);
  if (!e?.header) return;
  const n = e.header.parts;
  for (let i = 0; i < n; i++) if (e.parts[i] == null) return;
  partBuf.delete(id);
  handleMsg(e.gid, e.topic, { ...e.header, audio: e.parts.join('') }, e.packet);
}

async function onMsg(gid, topic, payload, packet) {
  if (!payload?.length) return;
  const k = await gkey(gid);
  const m = await C.unseal(k, payload);
  if (!m) return;
  if (Date.now() - m.ts > TTL) {
    if (packet?.retain) { net.clear(topic); for (let i = 0; i < (m.parts || 0); i++) net.clear(T.part(gid, m.id, i)); }
    return;
  }
  if (S().messages[gid]?.some(x => x.id === m.id)) return;
  if (m.parts) {
    const e = partBuf.get(m.id) || { parts: [] };
    Object.assign(e, { header: m, topic, packet, gid });
    partBuf.set(m.id, e);
    tryAssemble(m.id);
    return;
  }
  return handleMsg(gid, topic, m, packet);
}

async function handleMsg(gid, topic, m, packet) {
  if (S().messages[gid]?.some(x => x.id === m.id)) return;
  const mine = m.from === S().profile.uid;
  const { audio, parts: _parts, ...meta } = m;
  if (m.type === 'voice' && audio) await voiceStore.put(m.id, C.b64ToBlob(audio, m.mime));
  const fresh = !packet?.retain || Date.now() - m.ts < 90000;
  const added = addMessage(gid, { ...meta, mine, heard: mine || !fresh ? mine : false });
  if (!added || mine) return;
  const g = S().groups[gid];
  const label = m.type === 'voice' ? `pesan suara ${Math.round(m.dur)} dtk` : m.type === 'sos' ? 'SOS!' : 'manggil semua';
  patchGroup(gid, { lastTs: m.ts, lastText: `${m.name}: ${label}`, unread: activeGid === gid ? 0 : (g?.unread || 0) + 1 });
  if (!fresh) return;
  if (m.type === 'voice') {
    if (S().settings.autoplay && !S().tx) player.enqueue({ id: m.id, gid, from: m.from, name: m.name, color: m.color, dur: m.dur });
    else { sfx('incoming'); buzz('light'); }
  } else {
    sfx('ping'); buzz(m.type === 'sos' ? 'heavy' : 'medium');
    toast(m.type === 'sos' ? `SOS dari ${m.name} (${g?.name})` : `${m.name} manggil semua di ${g?.name}`, m.type === 'sos' ? 'danger' : 'info', 4000);
  }
  if (document.hidden) notify(`${m.name} · ${g?.name || 'Sinyal'}`, m.type === 'voice' ? `Pesan suara (${Math.round(m.dur)} dtk)` : m.type === 'sos' ? 'SOS! Butuh bantuan' : 'Manggil semua anggota');
}

function expireLocal() {
  const now = Date.now();
  const all = S().messages;
  let changed = false;
  const next = {};
  for (const [gid, list] of Object.entries(all)) {
    const keep = list.filter(m => now - m.ts < 7 * TTL);
    if (keep.length !== list.length) { changed = true; list.filter(m => !keep.includes(m)).forEach(m => voiceStore.del(m.id)); }
    next[gid] = keep;
  }
  if (changed) set({ messages: next });
}

// ------------------------------------------------------------------ floor plans
// keep plans small enough for public brokers (~100KB per message)
function compactPlan(p) {
  const rooms = (p.rooms || []).map(r => ({ ...r, samples: (r.samples || []).slice(-16) }));
  let out = { ...p, rooms };
  let guard = 0;
  while (JSON.stringify(out).length > 80000 && guard++ < 20) {
    out = { ...out, rooms: out.rooms.map(r => ({ ...r, samples: r.samples.slice(Math.ceil(r.samples.length * 0.25)) })) };
  }
  return out;
}

async function publishPlan(p) {
  const k = await gkey(p.gid);
  if (k) net.publish(T.plan(p.gid, p.id), await C.seal(k, compactPlan(p)), { retain: true });
}

export async function savePlan(plan) {
  const p = compactPlan({ ...plan, updatedAt: Date.now(), by: S().profile.uid });
  set({ plans: { ...S().plans, [p.id]: p } });
  publishPlan(p);
  scheduleCloudPlans(p.gid);
  return p;
}

// ---- durable store sync (meta, floor plans, roster)
const cloudPlanT = new Map();
function scheduleCloudPlans(gid) {
  clearTimeout(cloudPlanT.get(gid));
  cloudPlanT.set(gid, setTimeout(() => pushCloudPlans(gid), 5000));
}
function mergePlanMaps(a = {}, b = {}) {
  const out = { ...a };
  for (const [id, p] of Object.entries(b)) {
    const o = out[id];
    if (!o || (p.updatedAt || 0) > (o.updatedAt || 0)) out[id] = o && !p.deleted && !o.deleted ? { ...p, rooms: mergeRooms(o.rooms, p.rooms) } : p;
  }
  return out;
}
async function pushCloudPlans(gid) {
  const k = await gkey(gid);
  if (!k) return;
  const remoteBytes = await cloudGet(`g/${gid}/plans`);
  const remote = remoteBytes ? (await C.unseal(k, remoteBytes))?.plans || {} : {};
  const mine = Object.fromEntries(Object.entries(S().plans).filter(([, p]) => p.gid === gid));
  for (const id of deletedPlans.get(gid) || []) mine[id] = { id, gid, deleted: true, updatedAt: Date.now() };
  const merged = mergePlanMaps(remote, mine);
  for (const id of Object.keys(merged)) if (!merged[id].deleted) merged[id] = compactPlan(merged[id]);
  await cloudPut(`g/${gid}/plans`, await C.seal(k, { plans: merged }));
  deletedPlans.delete(gid);
}
const deletedPlans = new Map();
const pulled = new Map();
export async function pullCloud(gid, force = false) {
  if (!force && Date.now() - (pulled.get(gid) || 0) < 5 * 60000) return;
  pulled.set(gid, Date.now());
  const k = await gkey(gid);
  if (!k) return;
  const [metaB, plansB, roster] = await Promise.all([cloudGet(`g/${gid}/meta`), cloudGet(`g/${gid}/plans`), cloudList(`g/${gid}/m/`)]);
  if (metaB) { const m = await C.unseal(k, metaB); if (m) applyMeta(gid, m); }
  if (plansB) {
    const remote = (await C.unseal(k, plansB))?.plans || {};
    const cur = { ...S().plans };
    let changed = false;
    for (const [id, p] of Object.entries(remote)) {
      const o = cur[id];
      if (p.deleted) { if (o && (o.updatedAt || 0) <= p.updatedAt) { delete cur[id]; changed = true; } continue; }
      if (!o || (p.updatedAt || 0) > (o.updatedAt || 0)) { cur[id] = { ...p, gid, rooms: mergeRooms(o?.rooms, p.rooms) }; changed = true; }
    }
    if (changed) set({ plans: cur });
  }
  for (const { bytes } of roster) {
    const c = await C.unseal(k, bytes);
    if (!c?.uid || c.uid === S().profile.uid) continue;
    const cur = S().members[gid]?.[c.uid];
    if (!cur || (cur.cloud && (c.ts || 0) > (cur.ts || 0))) { setMember(gid, c.uid, { ...cur, ...c, cloud: true }); watchPres(c.uid); }
  }
}
// my roster card in the durable store: name, phone, last location (throttled)
const rosterAt = new Map();
export async function pushRosterCard(gid, force = false) {
  const last = rosterAt.get(gid);
  const loc = S().myLoc;
  if (!force && last && Date.now() - last.at < 30 * 60000 && (!loc || !last.loc || distM(loc, last.loc) < 150)) return;
  const k = await gkey(gid);
  if (!k || !S().profile) return;
  const card = { ...myCard(), trail: [] };
  if (await cloudPut(`g/${gid}/m/${S().profile.uid}`, await C.seal(k, card))) rosterAt.set(gid, { at: Date.now(), loc });
}
export function pushAllRoster(force = false) { for (const gid of Object.keys(S().groups)) pushRosterCard(gid, force); }

export async function deletePlan(plan) {
  const { [plan.id]: _x, ...rest } = S().plans;
  set({ plans: rest });
  deletedPlans.set(plan.gid, [...(deletedPlans.get(plan.gid) || []), plan.id]);
  scheduleCloudPlans(plan.gid);
  await net.clear(T.plan(plan.gid, plan.id));
  const r = S().myRoom;
  if (r.manual?.planId === plan.id || r.detected?.planId === plan.id) set({ myRoom: { mode: 'auto', manual: null, detected: null } });
}

function mergeRooms(a = [], b = []) {
  // b is the incoming plan; keep samples from both (fingerprints from every member's phone)
  return b.map(r => {
    const old = a.find(x => x.id === r.id);
    if (!old) return r;
    const ids = new Set((r.samples || []).map(s => s.id));
    const extra = (old.samples || []).filter(s => !ids.has(s.id) && s.ts > (r.samplesResetAt || 0));
    return { ...r, samples: [...(r.samples || []), ...extra].slice(-40) };
  });
}

async function onPlan(gid, planId, payload) {
  if (!payload?.length) {
    if (S().plans[planId]) { const { [planId]: _x, ...rest } = S().plans; set({ plans: rest }); }
    return;
  }
  const k = await gkey(gid);
  const p = await C.unseal(k, payload);
  if (!p || p.id !== planId) return;
  const old = S().plans[planId];
  if (old && old.updatedAt > p.updatedAt) return;
  set({ plans: { ...S().plans, [planId]: { ...p, gid, rooms: mergeRooms(old?.rooms, p.rooms) } } });
}

// ------------------------------------------------------------------ invites
export async function sendInvite(entry, gid) {
  const me = S().profile, id = S().identity, g = S().groups[gid];
  const k = await C.sharedKey(id.priv, entry.pub);
  const body = await C.seal(k, {
    type: 'invite', key: g.key, groupName: g.name, groupColor: g.color, createdBy: g.createdBy, createdAt: g.createdAt,
    from: { uid: me.uid, name: me.name, color: me.color }, ts: Date.now()
  });
  const wrapper = C.json.enc({ v: 1, pub: id.pub, d: C.b64u.enc(body) });
  return net.publish(`${T.inbox(entry.uid)}/${C.randId(6)}`, wrapper, { retain: true });
}

async function onInbox(topic, payload) {
  if (!payload?.length) return;
  const w = C.json.dec(payload);
  net.clear(topic);
  if (!w?.pub || !w.d) return;
  try {
    const k = await C.sharedKey(S().identity.priv, w.pub);
    const inv = await C.unseal(k, C.b64u.dec(w.d));
    if (!inv || inv.type !== 'invite') return;
    if (Date.now() - inv.ts > 7 * TTL) return;
    const gid = await C.groupIdFromKey(inv.key);
    if (S().groups[gid] || S().invites.some(i => i.gid === gid)) return;
    set({ invites: [...S().invites, { id: C.randId(4), gid, ...inv }] });
    sfx('incoming'); buzz('medium');
    if (document.hidden) notify('Undangan grup', `${inv.from.name} ngajak kamu ke "${inv.groupName}"`);
  } catch (e) { console.warn('inbox', e); }
}

export async function acceptInvite(inv) {
  set({ invites: S().invites.filter(i => i.id !== inv.id) });
  return joinWithKey(inv.key, { name: inv.groupName, color: inv.groupColor, createdBy: inv.createdBy, createdAt: inv.createdAt });
}
export function declineInvite(inv) { set({ invites: S().invites.filter(i => i.id !== inv.id) }); }

// ------------------------------------------------------------------ identity
export async function createProfile({ name, phone, color }) {
  const identity = S().identity || await C.newIdentity();
  const uid = S().profile?.uid || C.randId(10);
  const phoneHash = phone ? await C.phoneHash(phone) : null;
  const old = S().profile;
  set({ identity, profile: { uid, name: name.trim(), phone, color, phoneHash } });
  if (old?.phoneHash && old.phoneHash !== phoneHash) net.clear(T.dir(old.phoneHash));
  if (started) { publishDirectory(); for (const gid of Object.keys(S().groups)) { publishMember(gid); pushRosterCard(gid, true); } }
}

export async function wipeAll() {
  const me = S().profile;
  if (me) {
    for (const gid of Object.keys(S().groups)) await net.clear(T.mem(gid, me.uid));
    if (me.phoneHash) await net.clear(T.dir(me.phoneHash));
    await net.clear(T.pres(me.uid));
  }
}

export { net };

// ------------------------------------------------------------------ room helpers
export async function addRoomSamples(planId, roomId, samples) {
  const p = S().plans[planId];
  if (!p) return null;
  const rooms = p.rooms.map(r => (r.id === roomId ? { ...r, samples: [...(r.samples || []), ...samples].slice(-40) } : r));
  return savePlan({ ...p, rooms });
}

export async function ensurePlan(gid, name = 'Rumah') {
  const existing = Object.values(S().plans).filter(p => p.gid === gid);
  if (existing.length) return existing[0];
  return savePlan({ id: C.randId(6), gid, name, w: 12, h: 10, rooms: [] });
}
