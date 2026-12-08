import { Capacitor } from '@capacitor/core';
// Sinyal protocol: groups, members, voice messages, floor plans, directory, invites.
import { net, BROKERS, PREFIX as P } from './lib/net.js';
import * as C from './lib/crypto.js';
import { S, set, toast, patchGroup, setMember, addMessage, patchMessage, myCurrentRoom, useStore } from './store.js';
import { voiceStore, player, setPlayHooks } from './lib/voice.js';
import { sfx, buzz } from './lib/sfx.js';
import { notify } from './lib/device.js';
import { distM, onLocation, getTrail } from './lib/location.js';
import { cloudGet, cloudPut, cloudList } from './lib/cloud.js';
import { sendPush } from './lib/push.js';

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
  setPlayHooks(item => { const m = (S().messages[item.gid] || []).find(x => x.id === item.id); markHeard(item.gid, m); }, item => speak(`Dari ${item.name}`));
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
    if (fastMode.size) { if (since > 2000) pushAllMembers(); return; }   // live games: near real-time
    if ((moved > Math.max(4, loc.acc * 0.6) && since > 3000) || since > 15000) pushAllMembers();
  });
  let lastRoom = null;
  useRoomWatch(r => { const id = r ? r.roomId + r.planId : null; if (id !== lastRoom) { lastRoom = id; pushAllMembers(); } });
  let lastBat = null;
  useBatteryWatch(b => { checkBattery(b); if (b && Math.abs((lastBat ?? -99) - b.level) >= 5) { lastBat = b.level; pushAllMembers(); } });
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
    [T.sync(gid)]: (t, p) => onSync(gid, p),
    [`${P}/g/${gid}/game`]: (t, p) => gameIn(gid, 'game', p),
    [`${P}/g/${gid}/gact`]: (t, p) => gameIn(gid, 'gact', p),
    [`${P}/g/${gid}/gfx`]: (t, p) => gameIn(gid, 'gfx', p)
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
  const body = await C.seal(k, { name: g.name, color: g.color, createdBy: g.createdBy, createdAt: g.createdAt, places: g.places || [], meet: g.meet || null, emoji: g.emoji || null, desc: g.desc || null, ts: Date.now() });
  const ok = await net.publish(T.meta(gid), body, { retain: true });
  if (ok && S().groups[gid] && !S().groups[gid].synced) patchGroup(gid, { synced: true });
  const sig = g.name + '|' + g.color + '|' + JSON.stringify(g.places || []) + '|' + JSON.stringify(g.meet || null) + '|' + (g.emoji || '') + '|' + (g.desc || '');
  if (S().groups[gid]?.cloudMeta !== sig && await cloudPut(`g/${gid}/meta`, body)) patchGroup(gid, { cloudMeta: sig });
  return ok;
}

export async function renameGroup(gid, name, color, extra = {}) {
  patchGroup(gid, { name, color, ...extra });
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
  if (!g) return;
  const patch = {};
  if (g.unknown || !g.synced || g.name !== m.name || g.color !== m.color) Object.assign(patch, { name: m.name, color: m.color, createdBy: m.createdBy, createdAt: m.createdAt || g.createdAt, unknown: false, synced: true });
  if (m.places && JSON.stringify(m.places) !== JSON.stringify(g.places || [])) patch.places = m.places;
  if (m.emoji !== undefined && m.emoji !== (g.emoji || null)) patch.emoji = m.emoji;
  if (m.desc !== undefined && m.desc !== (g.desc || null)) patch.desc = m.desc;
  if (m.meet !== undefined && (!g.meet || !m.meet || (m.meet.ts || 0) >= (g.meet.ts || 0)) && JSON.stringify(m.meet) !== JSON.stringify(g.meet || null)) patch.meet = m.meet;
  if (Object.keys(patch).length) patchGroup(gid, patch);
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
    status: me.status || null,
    push: me.push || null,
    med: S().settings.medShare ? (S().settings.med || null) : null,
    emoji: me.emoji || null,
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
  checkFences(gid, card);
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
  checkFences(gid, card);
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
// UI-side composer state (reply target, voice effect) read when sending
export const compose = { reply: {}, fx: 'none' };
function replyFor(gid) { const r = compose.reply[gid]; delete compose.reply[gid]; return r || undefined; }
export const meHeader = () => { const me = S().profile; return { from: me.uid, name: me.name, color: me.color, emoji: me.emoji || undefined }; };

export async function sendVoice(gid, { blob, dur, peaks, mime }) {
  return sendBlobMsg(gid, blob, { type: 'voice', dur: Math.round(dur * 10) / 10, peaks, mime, fx: compose.fx !== 'none' ? compose.fx : undefined, reply: replyFor(gid) }, 'Kamu: pesan suara');
}
export async function sendPhoto(gid, blob, { w, h, caption }) {
  return sendBlobMsg(gid, blob, { type: 'photo', mime: blob.type || 'image/jpeg', w, h, caption: caption || undefined, reply: replyFor(gid) }, 'Kamu: 📷 foto');
}
async function sendBlobMsg(gid, blob, extra, last) {
  const k = await gkey(gid);
  const id = `${Date.now().toString(36)}${C.randId(3)}`;
  const audio = await C.blobToB64(blob);
  const msg = { id, ...meHeader(), ...extra, ts: Date.now() };
  await voiceStore.put(id, blob);
  addMessage(gid, { ...msg, heard: true, mine: true, status: 'sending' });
  patchGroup(gid, { lastTs: msg.ts, lastText: last });
  let ok;
  if (audio.length <= CHUNK) ok = await net.publish(T.msg(gid, id), await C.seal(k, { ...msg, audio }), { retain: true });
  else {
    const parts = Math.ceil(audio.length / CHUNK);
    const res = [];
    for (let i = 0; i < parts; i++) res.push(net.publish(T.part(gid, id, i), await C.seal(k, { id, i, d: audio.slice(i * CHUNK, (i + 1) * CHUNK) }), { retain: true }));
    ok = (await Promise.all(res)).every(Boolean) && await net.publish(T.msg(gid, id), await C.seal(k, { ...msg, parts }), { retain: true });
  }
  patchMessage(gid, id, { status: ok ? 'sent' : 'failed' });
  notifyGroup(gid, msg);
  return ok;
}

// Wake up members whose app is closed (iPhone home-screen app, browsers) with a push notification.
const PUSH_TYPES = new Set(['voice', 'text', 'status', 'sos', 'ping', 'rollcall', 'checkin', 'meet', 'photo', 'poll', 'event']);
export function notifyGroup(gid, m) {
  if (!PUSH_TYPES.has(m.type)) return;
  const g = S().groups[gid];
  const me = S().profile;
  const subs = [];
  for (const c of Object.values(S().members[gid] || {})) {
    if (c.uid === me.uid || !c.push) continue;
    const p = S().pres[c.uid];
    const away = Date.now() - (c.ts || 0) > 30000 || (p && p.online === false);
    if (away || m.type === 'sos') subs.push(c.push);
  }
  if (!subs.length) return;
  const urgent = m.type === 'sos';
  sendPush(subs, {
    title: urgent ? `🆘 SOS dari ${me.name}!` : `${me.name} · ${g?.name || 'Sinyal'}`,
    body: urgent ? 'Butuh bantuan sekarang. Tap buat lihat lokasi.' : m.type === 'voice' ? `🎙️ Pesan suara ${Math.round(m.dur || 0)} dtk · tap buat dengerin` : msgLabel(m),
    tag: `${gid}`.slice(0, 24), url: `./?open=${gid}`, urgent
  });
}

const EVENT = new Set(['react', 'heard', 'unsend', 'rollans', 'vote', 'rsvp']);
export function msgLabel(m) {
  switch (m.type) {
    case 'voice': return `pesan suara ${Math.round(m.dur || 0)} dtk`;
    case 'sos': return 'SOS!';
    case 'ping': return 'manggil semua';
    case 'text': case 'status': return m.text;
    case 'checkin': return `check-in${m.place ? ' di ' + m.place : ''}`;
    case 'rollcall': return 'absen: semua aman?';
    case 'battery': return `baterai tinggal ${m.level}%`;
    case 'meet': return m.clear ? 'hapus titik kumpul' : `titik kumpul: ${m.label || 'di peta'}`;
    case 'photo': return `📷 foto${m.caption ? ': ' + m.caption : ''}`;
    case 'sticker': return m.sticker;
    case 'poll': return `📊 voting: ${m.q}`;
    case 'event': return `📅 agenda: ${m.title}`;
    default: return 'pesan';
  }
}

// Send any small message (text, status, check-in, events…) to a group.
export async function sendMsg(gid, type, extra = {}) {
  const me = S().profile, k = await gkey(gid);
  if (!k) return false;
  const id = `${Date.now().toString(36)}${C.randId(3)}`;
  const msg = { id, ...meHeader(), type, ts: Date.now(), ...(EVENT.has(type) ? {} : { reply: replyFor(gid) }), ...extra };
  void me;
  if (EVENT.has(type)) applyEvent(gid, msg);
  else {
    addMessage(gid, { ...msg, mine: true, heard: true, status: 'sending' });
    patchGroup(gid, { lastTs: msg.ts, lastText: `Kamu: ${msgLabel(msg)}` });
  }
  const ok = await net.publish(T.msg(gid, id), await C.seal(k, msg), { retain: true });
  if (!EVENT.has(type)) { patchMessage(gid, id, { status: ok ? 'sent' : 'failed' }); notifyGroup(gid, msg); }
  return ok;
}
export const sendPing = (gid, kind = 'ping') => sendMsg(gid, kind, kind === 'sos' && S().myLoc ? { loc: { lat: S().myLoc.lat, lng: S().myLoc.lng, acc: S().myLoc.acc } } : {});

// reactions, read receipts, unsend, roll-call answers modify an existing message
const pendingEv = new Map();
function applyEvent(gid, ev) {
  const list = S().messages[gid] || [];
  const t = list.find(x => x.id === ev.target);
  if (!t) { pendingEv.set(gid, [...(pendingEv.get(gid) || []), ev].slice(-200)); return; }
  if (ev.type === 'unsend') {
    if (t.from !== ev.from) return;
    set({ messages: { ...S().messages, [gid]: list.filter(x => x.id !== ev.target) } });
    voiceStore.del(ev.target);
    if (S().playing?.id === ev.target) player.stop();
    return;
  }
  if (ev.type === 'react') patchMessage(gid, t.id, { reacts: { ...(t.reacts || {}), [ev.from]: ev.emoji || null } });
  if (ev.type === 'heard' && !(t.heardBy || []).includes(ev.from)) patchMessage(gid, t.id, { heardBy: [...(t.heardBy || []), ev.from] });
  if (ev.type === 'rollans') patchMessage(gid, t.id, { answers: { ...(t.answers || {}), [ev.from]: { ok: ev.ok, name: ev.name, ts: ev.ts } } });
  if (ev.type === 'vote') patchMessage(gid, t.id, { votes: { ...(t.votes || {}), [ev.from]: ev.opt } });
  if (ev.type === 'rsvp') patchMessage(gid, t.id, { rsvp: { ...(t.rsvp || {}), [ev.from]: { go: ev.go, name: ev.name } } });
}
function flushPending(gid, id) {
  const p = pendingEv.get(gid);
  if (!p) return;
  const mine = p.filter(e => e.target === id);
  if (!mine.length) return;
  pendingEv.set(gid, p.filter(e => e.target !== id));
  mine.forEach(e => applyEvent(gid, e));
}
export async function unsendMsg(gid, id) {
  const m = (S().messages[gid] || []).find(x => x.id === id);
  await sendMsg(gid, 'unsend', { target: id });
  net.clear(T.msg(gid, id));
  for (let i = 0; i < (m?.parts || 0); i++) net.clear(T.part(gid, id, i));
}
export const reactMsg = (gid, id, emoji) => sendMsg(gid, 'react', { target: id, emoji });
export function markHeard(gid, m) {
  if (!m || m.mine || m.heardSent) return;
  patchMessage(gid, m.id, { heardSent: true });
  sendMsg(gid, 'heard', { target: m.id });
}

function quietNow() {
  const st = S().settings;
  if (!st.quiet) return false;
  const h = new Date().getHours() + new Date().getMinutes() / 60;
  const a = st.quietFrom ?? 22, b = st.quietTo ?? 6;
  return a < b ? h >= a && h < b : h >= a || h < b;
}
export const isQuiet = quietNow;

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
  if (EVENT.has(m.type)) { if (m.from !== S().profile.uid) applyEvent(gid, m); return; }
  if (S().messages[gid]?.some(x => x.id === m.id)) return;
  const mine = m.from === S().profile.uid;
  const { audio, parts: _parts, ...meta } = m;
  if ((m.type === 'voice' || m.type === 'photo') && audio) await voiceStore.put(m.id, C.b64ToBlob(audio, m.mime));
  const fresh = !packet?.retain || Date.now() - m.ts < 90000;
  const added = addMessage(gid, { ...meta, mine, heard: mine || !fresh ? mine : false });
  if (added) flushPending(gid, m.id);
  if (!added || mine) return;
  const g = S().groups[gid];
  if (m.type === 'meet') applyMeetMsg(gid, m);
  patchGroup(gid, { lastTs: m.ts, lastText: `${m.name}: ${msgLabel(m)}`, unread: activeGid === gid ? 0 : (g?.unread || 0) + 1 });
  if (!fresh) return;
  const muted = g?.muted || quietNow();
  if (m.type === 'sos') {
    set({ alert: { gid, m } });
    buzz('heavy');
  } else if (m.type === 'voice') {
    if (S().settings.autoplay && !S().tx && !muted) player.enqueue({ id: m.id, gid, from: m.from, name: m.name, color: m.color, dur: m.dur });
    else if (!muted) { sfx('incoming'); buzz('light'); }
  } else if (!muted) {
    const mentioned = m.text && new RegExp(`@${S().profile.name.split(' ')[0]}\\b`, 'i').test(m.text);
    if (mentioned) toast(`${m.name} nyebut kamu: ${m.text.slice(0, 60)}`, 'info', 4000);
    sfx(m.type === 'ping' || m.type === 'rollcall' || mentioned ? 'ping' : S().settings.tone || 'incoming'); buzz(m.type === 'ping' || mentioned ? 'medium' : 'light');
    if ((m.type === 'text' || m.type === 'status') && S().settings.tts) speak(`${m.name}: ${m.text}`);
    if (m.type === 'ping') toast(`${m.name} manggil semua di ${g?.name}`, 'info', 4000);
  }
  if (m.type === 'rollcall') set({ rollcall: { gid, id: m.id, name: m.name } });
  if (m.type === 'event') scheduleEventReminder(gid, m);
  if (document.hidden && (!g?.muted || m.type === 'sos')) notify(`${m.name} · ${g?.name || 'Sinyal'}`, m.type === 'sos' ? 'SOS! Butuh bantuan' : m.type === 'voice' ? `Pesan suara (${Math.round(m.dur)} dtk)` : msgLabel(m));
}

// ---- agenda reminders (15 minutes before)
const evTimers = new Map();
export function scheduleEventReminder(gid, m) {
  const at = m.at - 15 * 60000;
  if (at < Date.now() || evTimers.has(m.id)) return;
  const g = S().groups[gid];
  evTimers.set(m.id, setTimeout(() => { sfx('ping'); toast(`📅 15 menit lagi: ${m.title}`, 'info', 6000); notify(g?.name || 'Agenda', `15 menit lagi: ${m.title}${m.place ? ' · ' + m.place : ''}`); }, Math.min(at - Date.now(), 2 ** 31 - 1)));
  import('@capacitor/local-notifications').then(({ LocalNotifications }) => {
    if (!Capacitor.isNativePlatform()) return;
    LocalNotifications.schedule({ notifications: [{ id: Math.floor(Math.random() * 1e6), title: `📅 ${m.title}`, body: `15 menit lagi${m.place ? ' · ' + m.place : ''}`, schedule: { at: new Date(at) }, smallIcon: 'ic_stat_notify' }] }).catch(() => {});
  });
}

// ---- places (geofences) & meeting point live in group meta
export async function savePlaces(gid, places) { patchGroup(gid, { places }); await publishMeta(gid); }
export async function setMeet(gid, meet) {
  patchGroup(gid, { meet: meet ? { ...meet, by: S().profile.uid, name: S().profile.name, ts: Date.now() } : null });
  publishMeta(gid);
  sendMsg(gid, 'meet', meet ? { lat: meet.lat, lng: meet.lng, label: meet.label } : { clear: true });
}
function applyMeetMsg(gid, m) {
  const g = S().groups[gid];
  if (!g || (g.meet && g.meet.ts > m.ts)) return;
  patchGroup(gid, { meet: m.clear ? null : { lat: m.lat, lng: m.lng, label: m.label, by: m.from, name: m.name, ts: m.ts } });
}
const fence = new Map(); // gid:uid:placeId -> inside
export function checkFences(gid, card) {
  const g = S().groups[gid];
  if (!g?.places?.length || !card?.loc) return;
  for (const p of g.places) {
    const key = `${gid}:${card.uid}:${p.id}`;
    const d = distM(card.loc, p);
    const was = fence.get(key);
    const inside = was ? d < p.r + 30 : d < p.r;
    fence.set(key, inside);
    if (was === undefined || was === inside || Date.now() - card.loc.ts > 5 * 60000) continue;
    const me = card.uid === S().profile.uid;
    const text = `${me ? 'Kamu' : card.name} ${inside ? 'sampai di' : 'pergi dari'} ${p.name}`;
    const rem = me && inside && (S().settings.reminders || {})[p.id];
    if (rem) { sfx('ping'); buzz('heavy'); toast(`🔔 Pengingat di ${p.name}: ${rem}`, 'info', 8000); notify(`🔔 Kamu sampai di ${p.name}`, rem); }
    addMessage(gid, { id: `geo${Date.now().toString(36)}${C.randId(2)}`, type: 'geo', text, in: inside, place: p.name, from: card.uid, name: card.name, color: card.color, ts: Date.now(), mine: false, heard: true, local: true });
    if (!me) { if (!g.muted && !quietNow()) { sfx('join'); buzz('light'); } toast(text, 'ok', 3500); if (document.hidden) notify(g.name, text); }
  }
}

// ---- low battery heads-up (once per 6 h)
let lastBatAlert = 0;
export function checkBattery(b) {
  if (!b || b.charging || b.level > 15 || Date.now() - lastBatAlert < 6 * 3600 * 1000) return;
  lastBatAlert = Date.now();
  for (const gid of Object.keys(S().groups)) sendMsg(gid, 'battery', { level: b.level });
}

// ---- text-to-speech (native plugin on Android, Web Speech elsewhere)
let ttsMod = null;
export async function speak(text) {
  try {
    if (Capacitor.isNativePlatform()) {
      ttsMod ||= (await import('@capacitor-community/text-to-speech')).TextToSpeech;
      await ttsMod.speak({ text, lang: 'id-ID', rate: 1.0, category: 'playback' });
    } else if ('speechSynthesis' in window) {
      const u = new SpeechSynthesisUtterance(text); u.lang = 'id-ID';
      speechSynthesis.cancel(); speechSynthesis.speak(u);
      await new Promise(r => { u.onend = r; u.onerror = r; setTimeout(r, 6000); });
    }
  } catch (e) { console.warn('tts', e?.message); }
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
export async function createProfile({ name, phone, color, status }) {
  const identity = S().identity || await C.newIdentity();
  const uid = S().profile?.uid || C.randId(10);
  const phoneHash = phone ? await C.phoneHash(phone) : null;
  const old = S().profile;
  set({ identity, profile: { uid, name: name.trim(), phone, color, phoneHash, status: status ?? S().profile?.status ?? '' } });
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

// ------------------------------------------------------------------ games transport
// Game engine plugs in here: encrypted per-group topics game (state, retained), gact (actions), gfx (effects).
export const gameHooks = { onState: null, onAction: null, onFx: null };
export const fastMode = new Set();     // gids with a live game → faster location updates
async function gameIn(gid, kind, payload) {
  if (!payload?.length) { if (kind === 'game') gameHooks.onState?.(gid, null); return; }
  const k = await gkey(gid);
  const m = await C.unseal(k, payload);
  if (!m) return;
  if (kind === 'game') gameHooks.onState?.(gid, m);
  else if (kind === 'gact') gameHooks.onAction?.(gid, m);
  else gameHooks.onFx?.(gid, m);
}
export async function gamePublish(gid, kind, obj) {
  const k = await gkey(gid);
  if (!k) return false;
  return net.publish(`${P}/g/${gid}/${kind}`, await C.seal(k, obj), { retain: kind === 'game', qos: 1 });
}
export const gameClear = gid => net.clear(`${P}/g/${gid}/game`);
