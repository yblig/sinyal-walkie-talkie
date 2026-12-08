// Real-world location games on top of a group: the starting player's phone is the host
// (authoritative state, retained on g/<gid>/game); others send actions (gact) and effects (gfx).
import { create } from 'zustand';
import { S, toast, set as useStoreSet } from '../store.js';
import { gameHooks, gamePublish, gameClear, fastMode, pushAllRoster } from '../service.js';
import { distM, bearing } from '../lib/location.js';
import { randId, b64u, blobToB64, b64ToBlob } from '../lib/crypto.js';
import { sfx, buzz } from '../lib/sfx.js';
import { startRecording, voiceStore, player } from '../lib/voice.js';
import { GAMES, SKILLS, ROLE_SKILLS } from './catalog.js';

export const useGame = create(() => ({ games: {}, fx: {}, cool: {}, hud: {} }));
const G = () => useGame.getState();
const setG = p => useGame.setState(p);
const me = () => S().profile?.uid;

export const OPP = { 'hide:seeker': 'hider', 'hide:hider': 'seeker', 'zombie:zombie': 'human', 'zombie:human': 'zombie' };

// ---------------------------------------------------------------- helpers
export function myRole(st) { return st?.roles?.[me()] || null; }
export const isAlive = (st, uid) => !st.caught?.[uid];
export const card = (gid, uid) => S().members[gid]?.[uid];
export const locOf = (gid, uid) => { const c = card(gid, uid); return c?.loc && Date.now() - c.loc.ts < 3 * 60000 ? c.loc : null; };
export function myLoc() { return S().myLoc; }
function offset(center, meters, angle) {
  const dy = Math.cos(angle) * meters, dx = Math.sin(angle) * meters;
  return { lat: center.lat + dy / 111320, lng: center.lng + dx / (111320 * Math.cos(center.lat * Math.PI / 180)) };
}
export function randomIn(center, r) { return offset(center, r * Math.sqrt(Math.random()), Math.random() * Math.PI * 2); }
const fxOf = gid => G().fx[gid] || {};
function patchFx(gid, p) { setG({ fx: { ...G().fx, [gid]: { ...fxOf(gid), ...p } } }); }
function patchHud(gid, p) { setG({ hud: { ...G().hud, [gid]: { ...(G().hud[gid] || {}), ...p } } }); }
function log(st, text) { st.log = [...(st.log || []), { ts: Date.now(), text }].slice(-30); }

// targets the player hunts (for radar etc.)
export function opponents(gid, st, includeDecoys = false) {
  const role = myRole(st), opp = OPP[`${st.kind}:${role}`];
  const list = [];
  for (const [uid, r] of Object.entries(st.roles)) {
    if (uid === me() || r !== opp || !isAlive(st, uid)) continue;
    const l = locOf(gid, uid);
    if (l) list.push({ uid, ...l });
  }
  if (includeDecoys) for (const d of fxOf(gid).decoys || []) if (d.until > Date.now() && d.from !== me()) list.push({ uid: 'decoy', lat: d.lat, lng: d.lng, acc: 10 });
  return list;
}
export function nearest(gid, st, includeDecoys) {
  const ml = myLoc();
  if (!ml) return null;
  let best = null;
  for (const o of opponents(gid, st, includeDecoys)) { const d = distM(ml, o); if (!best || d < best.d) best = { ...o, d }; }
  return best;
}

// ---------------------------------------------------------------- start / end
export async function startGame(gid, kind, { roles, minutes = 10, hideSec = 60, radius = 150 }) {
  const ml = myLoc();
  if (!ml) throw new Error('NO_GPS');
  const now = Date.now();
  const st = {
    id: randId(4), kind, host: me(), v: 1, t0: now, center: { lat: ml.lat, lng: ml.lng }, radius,
    phase: kind === 'hide' || kind === 'zombie' ? 'hiding' : 'play',
    hideEnd: now + (kind === 'hide' ? hideSec : kind === 'zombie' ? 20 : 0) * 1000,
    endAt: now + (kind === 'hide' || kind === 'zombie' ? (kind === 'hide' ? hideSec : 20) * 1000 : 0) + minutes * 60000,
    roles, caught: {}, scores: Object.fromEntries(Object.keys(roles).map(u => [u, 0])), out: {}, log: []
  };
  if (kind === 'treasure') {
    const n = Math.max(4, Math.min(14, Math.round(radius / 25) + Object.keys(roles).length));
    st.treasures = Array.from({ length: n }, (_, i) => ({ id: randId(3), ...randomIn(st.center, radius * 0.9), pts: i % 3 === 0 ? 3 : 1, taken: null }));
  }
  if (kind === 'zone') st.zone = { ...randomIn(st.center, radius * 0.7), r: Math.max(15, Math.round(radius / 6)), until: now + 90000 };
  log(st, `${GAMES[kind].name} dimulai!`);
  setState(gid, st);
  await gamePublish(gid, 'game', st);
  return st;
}

export async function endGame(gid, reason = 'Host ngakhirin game') {
  const st = G().games[gid];
  if (!st) return;
  if (st.host === me()) { const n = finish({ ...st }, null, reason); await pushState(gid, n); }
}
export function closeGame(gid) {
  const { [gid]: _, ...rest } = G().games;
  setG({ games: rest });
  fastMode.delete(gid);
}
export async function clearGame(gid) { closeGame(gid); await gameClear(gid); }

function finish(st, winner, reason) {
  st.phase = 'end'; st.endedAt = Date.now();
  const uids = Object.keys(st.roles);
  if (st.kind === 'hide') {
    const hiders = uids.filter(u => st.roles[u] === 'hider');
    const left = hiders.filter(u => isAlive(st, u));
    st.winner = winner || (left.length ? 'hider' : 'seeker');
    for (const u of hiders) st.scores[u] = (st.scores[u] || 0) + (isAlive(st, u) ? 3 : Math.round(((st.caught[u].ts - st.hideEnd) / 60000)));
  } else if (st.kind === 'zombie') {
    const humans = uids.filter(u => st.roles[u] === 'human');
    st.winner = winner || (humans.length ? 'human' : 'zombie');
    for (const u of humans) st.scores[u] = (st.scores[u] || 0) + 3;
  } else {
    const top = uids.sort((a, b) => (st.scores[b] || 0) - (st.scores[a] || 0))[0];
    st.winner = top;
  }
  log(st, reason || 'Game selesai');
  return st;
}

// ---------------------------------------------------------------- state sync
let prevPhase = {};
function setState(gid, st) {
  const prev = G().games[gid];
  setG({ games: { ...G().games, [gid]: st } });
  if (st && st.phase !== 'end') fastMode.add(gid); else fastMode.delete(gid);
  // feedback on transitions
  const key = st ? `${st.id}:${st.phase}` : null;
  if (st && prevPhase[gid] !== key) {
    if (!prev || prev.id !== st.id) { sfx('success'); buzz('success'); if (st.host !== me()) toast(`${GAMES[st.kind].emoji} ${GAMES[st.kind].name} dimulai! Cek tab Main`, 'ok', 4000); }
    else if (st.phase === 'play') { sfx('ping'); buzz('heavy'); toast(st.kind === 'hide' ? 'Seeker mulai nyari!' : 'Zombie mulai ngejar!', 'info', 3500); }
    else if (st.phase === 'end') { sfx('success'); buzz('success'); }
  }
  if (st && prev && prev.id === st.id && !prev.caught?.[me()] && st.caught?.[me()]) { sfx('error'); buzz('heavy'); toast('Kamu ketangkep!', 'err', 3000); }
  if (st && prev && prev.id === st.id && prev.roles[me()] === 'human' && st.roles[me()] === 'zombie') { sfx('error'); buzz('heavy'); toast('Kamu kegigit! Sekarang kamu Zombie 🧟', 'err', 3500); }
  prevPhase[gid] = key;
  if (st && st.phase === 'end' && !recorded.has(st.id)) { recorded.add(st.id); recordBoard(gid, st); }
}
const recorded = new Set();
function recordBoard(gid, st) {
  const board = { ...(S().board || {}) };
  const winners = st.kind === 'hide' || st.kind === 'zombie' ? Object.keys(st.roles).filter(u => st.roles[u] === st.winner) : [st.winner];
  for (const uid of Object.keys(st.roles)) {
    const c = uid === me() ? S().profile : card(gid, uid);
    const r = board[uid] || { uid, name: c?.name || 'Pemain', color: c?.color, pts: 0, games: 0, wins: 0 };
    const win = winners.includes(uid);
    board[uid] = { ...r, name: c?.name || r.name, color: c?.color || r.color, pts: r.pts + (st.scores[uid] || 0) + (win ? 5 : 0), games: r.games + 1, wins: r.wins + (win ? 1 : 0) };
  }
  useStoreSet({ board });
}
async function pushState(gid, st) {
  st.v = (st.v || 0) + 1;
  setState(gid, st);
  await gamePublish(gid, 'game', st);
}

gameHooks.onState = (gid, st) => {
  if (!st) { if (G().games[gid]) closeGame(gid); return; }
  const cur = G().games[gid];
  if (cur && cur.id === st.id && (cur.v || 0) >= (st.v || 0)) return;
  if (st.phase === 'end' && Date.now() - (st.endedAt || 0) > 30 * 60000) return; // stale
  setState(gid, st);
};

// ---------------------------------------------------------------- actions (sent to host)
export async function act(gid, a) {
  const st = G().games[gid];
  if (!st) return;
  const msg = { ...a, from: me(), gameId: st.id, ts: Date.now() };
  if (st.host === me()) hostHandle(gid, msg);
  else await gamePublish(gid, 'gact', msg);
}
gameHooks.onAction = (gid, a) => { const st = G().games[gid]; if (st && st.host === me() && a.gameId === st.id) hostHandle(gid, a); };

function close(gid, a, b, slack = 0) {
  const la = a === me() ? myLoc() : locOf(gid, a), lb = b === me() ? myLoc() : locOf(gid, b);
  if (!la || !lb) return false;
  return distM(la, lb) <= Math.min(40, Math.max(18, (la.acc + lb.acc) * 0.7)) + slack;
}
const nameOf = (gid, uid) => (uid === me() ? S().profile.name : card(gid, uid)?.name) || 'Pemain';

function hostHandle(gid, a) {
  const st = JSON.parse(JSON.stringify(G().games[gid] || null));
  if (!st || st.phase === 'end') return;
  let changed = false;
  if (a.a === 'caught' && st.kind === 'hide' && st.roles[a.from] === 'hider' && isAlive(st, a.from)) {
    st.caught[a.from] = { by: null, ts: Date.now() }; log(st, `${nameOf(gid, a.from)} ketangkep`); changed = true;
  }
  if (a.a === 'catch' && st.kind === 'hide' && st.phase === 'play' && st.roles[a.from] === 'seeker' && st.roles[a.target] === 'hider' && isAlive(st, a.target) && close(gid, a.from, a.target, 5)) {
    st.caught[a.target] = { by: a.from, ts: Date.now() }; st.scores[a.from] = (st.scores[a.from] || 0) + 2;
    log(st, `${nameOf(gid, a.from)} nangkep ${nameOf(gid, a.target)}!`); changed = true;
  }
  if (a.a === 'bite' && st.kind === 'zombie' && st.phase === 'play' && st.roles[a.from] === 'zombie' && st.roles[a.target] === 'human' && close(gid, a.from, a.target, 5)) {
    st.roles[a.target] = 'zombie'; st.scores[a.from] = (st.scores[a.from] || 0) + 2; st.bitten = { ...(st.bitten || {}), [a.target]: Date.now() };
    log(st, `${nameOf(gid, a.from)} gigit ${nameOf(gid, a.target)} 🧟`); changed = true;
  }
  if (a.a === 'take' && st.kind === 'treasure') {
    const t = st.treasures.find(x => x.id === a.tid);
    const l = a.from === me() ? myLoc() : locOf(gid, a.from);
    if (t && !t.taken && l && distM(l, t) <= Math.max(18, Math.min(35, l.acc))) {
      t.taken = a.from; st.scores[a.from] = (st.scores[a.from] || 0) + t.pts;
      log(st, `${nameOf(gid, a.from)} dapet harta ${t.pts === 3 ? 'emas' : 'perak'} (+${t.pts})`); changed = true;
    }
  }
  if (!changed) return;
  checkEnd(st);
  pushState(gid, st);
}

function checkEnd(st) {
  if (st.phase === 'end') return;
  const uids = Object.keys(st.roles);
  if (st.kind === 'hide' && !uids.some(u => st.roles[u] === 'hider' && isAlive(st, u))) finish(st, 'seeker', 'Semua hider ketangkep. Seeker menang!');
  if (st.kind === 'zombie' && !uids.some(u => st.roles[u] === 'human')) finish(st, 'zombie', 'Semua manusia jadi zombie!');
  if (st.kind === 'treasure' && st.treasures.every(t => t.taken)) finish(st, null, 'Semua harta udah ketemu!');
}

// host clock: phases, time-out, zone scoring, out-of-bounds
let lastHeartbeat = 0, lastZoneTick = 0;
setInterval(() => {
  for (const [gid, cur] of Object.entries(G().games)) {
    if (!cur || cur.host !== me() || cur.phase === 'end') continue;
    const st = JSON.parse(JSON.stringify(cur));
    const now = Date.now();
    let changed = false;
    if (st.phase === 'hiding' && now >= st.hideEnd) { st.phase = 'play'; log(st, st.kind === 'hide' ? 'Waktu ngumpet habis. Seeker nyari!' : 'Zombie mulai ngejar!'); changed = true; }
    if (st.phase === 'play' && now >= st.endAt) { finish(st, null, 'Waktu habis!'); changed = true; }
    if (st.kind === 'hide' && st.phase === 'play') {
      for (const [uid, r] of Object.entries(st.roles)) {
        if (r !== 'hider' || !isAlive(st, uid)) continue;
        const l = uid === me() ? myLoc() : locOf(gid, uid);
        if (l && distM(l, st.center) > st.radius + 12 && now - (st.out[uid] || 0) > 30000) { st.out[uid] = now; log(st, `${nameOf(gid, uid)} keluar area! Posisinya dibocorin`); changed = true; }
      }
    }
    if (st.kind === 'zone' && st.phase === 'play') {
      if (now - lastZoneTick >= 5000) {
        lastZoneTick = now;
        for (const uid of Object.keys(st.roles)) {
          const l = uid === me() ? myLoc() : locOf(gid, uid);
          if (l && distM(l, st.zone) <= st.zone.r + Math.min(10, l.acc / 2)) { st.scores[uid] = (st.scores[uid] || 0) + 1; changed = true; }
        }
      }
      if (now >= st.zone.until) { st.zone = { ...randomIn(st.center, st.radius * 0.75), r: st.zone.r, until: now + 90000 }; log(st, 'Zona pindah!'); changed = true; }
    }
    checkEnd(st);
    if (changed || now - lastHeartbeat > 10000) { lastHeartbeat = now; pushState(gid, st); }
  }
}, 1000);

// ---------------------------------------------------------------- skills & effects
export function cooldownLeft(gid, skill) { const c = G().cool[gid]; if (!c || c.game !== G().games[gid]?.id) return 0; return Math.max(0, (c[skill] || 0) - Date.now()); }
function setCool(gid, skill) { const id = G().games[gid]?.id; const c = G().cool[gid]?.game === id ? G().cool[gid] : { game: id }; setG({ cool: { ...G().cool, [gid]: { ...c, [skill]: Date.now() + SKILLS[skill].cd * 1000 } } }); }
export const skillsFor = st => ROLE_SKILLS[`${st.kind}:${myRole(st)}`] || [];

export async function useSkill(gid, skill) {
  const st = G().games[gid];
  if (!st || st.phase !== 'play' || cooldownLeft(gid, skill) > 0 || !isAlive(st, me())) return false;
  const now = Date.now();
  setCool(gid, skill);
  sfx('confirm'); buzz('medium');
  switch (skill) {
    case 'listen':
      patchHud(gid, { listening: now + 13000 });
      await gamePublish(gid, 'gfx', { fx: 'listen', from: me(), role: myRole(st), until: now + 10000 });
      break;
    case 'ping': case 'roar':
      await gamePublish(gid, 'gfx', { fx: 'ping', from: me(), role: myRole(st) });
      break;
    case 'radar': {
      const n = nearest(gid, st, true);
      patchHud(gid, { radar: { d: n ? Math.max(5, Math.round(n.d / 5) * 5) : null, until: now + 8000 } });
      break;
    }
    case 'hotcold': { const n = nearest(gid, st, true); patchHud(gid, { hotcold: { until: now + 20000, last: n?.d ?? null, trend: 0 } }); break; }
    case 'flash': {
      const opp = opponents(gid, st, true);
      if (!opp.length) { toast('Nggak ada lawan kebaca'); break; }
      const pick = opp[Math.floor(Math.random() * opp.length)];
      const fake = offset(pick, Math.random() * 18, Math.random() * Math.PI * 2);
      patchFx(gid, { reveals: [...(fxOf(gid).reveals || []), { uid: pick.uid, lat: fake.lat, lng: fake.lng, r: 25, until: now + 6000 }] });
      if (pick.uid !== 'decoy') gamePublish(gid, 'gfx', { fx: 'flashed', target: pick.uid, from: me() });
      break;
    }
    case 'silent': patchHud(gid, { silentUntil: now + 30000 }); break;
    case 'peek': patchHud(gid, { peekUntil: now + 6000 }); break;
    case 'decoy': {
      const ml = myLoc();
      if (!ml) break;
      const d = offset(ml, 40 + Math.random() * 40, Math.random() * Math.PI * 2);
      patchHud(gid, { myDecoy: { ...d, until: now + 40000 } });
      await gamePublish(gid, 'gfx', { fx: 'decoy', from: me(), lat: d.lat, lng: d.lng, until: now + 40000 });
      break;
    }
    case 'scan': patchHud(gid, { scanUntil: now + 8000 }); break;
  }
  return true;
}

let recording = false;
gameHooks.onFx = async (gid, f) => {
  const st = G().games[gid];
  if (!st || f.from === me()) return;
  const role = myRole(st), now = Date.now();
  const targeted = role && OPP[`${st.kind}:${f.role}`] === role && isAlive(st, me());
  const silent = (G().hud[gid]?.silentUntil || 0) > now;
  if (f.fx === 'listen' && targeted) {
    patchHud(gid, { eavesdrop: { until: f.until, silent } });
    if (silent || recording) return;
    sfx('squelch'); buzz('heavy');
    recording = true;
    try {
      const rec = await startRecording({});
      await new Promise(r => setTimeout(r, Math.max(1000, f.until - Date.now())));
      const out = await rec.stop();
      if (out?.blob?.size) await gamePublish(gid, 'gfx', { fx: 'gaudio', from: me(), to: f.from, mime: out.mime, dur: out.dur, audio: await blobToB64(out.blob) });
    } catch (e) { console.warn('eavesdrop', e?.message); }
    recording = false;
  }
  if (f.fx === 'gaudio' && f.to === me()) {
    const id = 'g' + randId(4);
    await voiceStore.put(id, b64ToBlob(f.audio, f.mime));
    player.enqueue({ id, gid, from: 'hidden', name: '???', color: '#555', dur: f.dur });
    patchHud(gid, { clips: (G().hud[gid]?.clips || 0) + 1 });
  }
  if (f.fx === 'ping' && targeted && !silent) {
    for (let i = 0; i < 3; i++) setTimeout(() => { sfx('ping', { volume: 1 }); buzz('heavy'); }, i * 700);
    toast(st.kind === 'zombie' ? '🔊 Zombie bikin HP kamu bunyi!' : '🔔 Seeker bunyiin HP kamu!', 'err', 2500);
  }
  if (f.fx === 'decoy') patchFx(gid, { decoys: [...(fxOf(gid).decoys || []).filter(d => d.until > now), f] });
  if (f.fx === 'flashed' && f.target === me()) { toast('⚡ Posisi kamu kebongkar sebentar!', 'err', 3000); buzz('heavy'); }
};

// hot/cold trend updater (local)
setInterval(() => {
  for (const [gid, h] of Object.entries(G().hud)) {
    const st = G().games[gid];
    if (!st || !h.hotcold || h.hotcold.until < Date.now()) continue;
    const n = nearest(gid, st, true);
    if (!n) continue;
    const trend = h.hotcold.last == null ? 0 : Math.sign(Math.round(h.hotcold.last - n.d));
    patchHud(gid, { hotcold: { ...h.hotcold, last: n.d, trend: trend || h.hotcold.trend } });
  }
}, 2000);

// ---------------------------------------------------------------- what the player may see on the map
export function visibility(gid, st, people) {
  const now = Date.now();
  const role = myRole(st);
  const out = { people: [], extras: [] };
  out.extras.push({ id: 'area', lat: st.center.lat, lng: st.center.lng, r: st.radius, color: GAMES[st.kind].color, dash: true, label: 'Batas area', labelTop: true });
  const spectator = !role || st.phase === 'end' || (st.kind === 'hide' && !isAlive(st, me()));
  const byRole = r => people.filter(p => st.roles[p.uid] === r);
  if (spectator || st.kind === 'treasure' || st.kind === 'zone') out.people = people.filter(p => st.roles[p.uid] || spectator);
  else if (st.kind === 'hide') {
    if (role === 'seeker') {
      out.people = byRole('hider').filter(p => isAlive(st, p.uid) && now - (st.out[p.uid] || 0) < 12000);
    } else {
      out.people = byRole('hider');
      if ((G().hud[gid]?.peekUntil || 0) > now) out.people = out.people.concat(byRole('seeker'));
    }
  } else if (st.kind === 'zombie') {
    const ml = myLoc();
    if (role === 'zombie') out.people = byRole('zombie');
    else {
      out.people = byRole('human').concat(byRole('zombie').filter(p => (G().hud[gid]?.peekUntil || 0) > now || (ml && p.card.loc && distM(ml, p.card.loc) < 60)));
    }
  }
  for (const r of fxOf(gid).reveals || []) if (r.until > now) out.extras.push({ id: 'rv' + r.until, lat: r.lat, lng: r.lng, r: r.r, color: '#ffd23f', label: '⚡ ketahuan' });
  const myDecoy = G().hud[gid]?.myDecoy;
  if (myDecoy && myDecoy.until > now) out.extras.push({ id: 'decoy', lat: myDecoy.lat, lng: myDecoy.lng, r: 8, color: '#b678ff', label: '🎭 umpan kamu' });
  if (st.kind === 'zone' && st.zone) out.extras.push({ id: 'zone', lat: st.zone.lat, lng: st.zone.lng, r: st.zone.r, color: '#ff7a1a', fill: 0.25, label: '👑 ZONA' });
  if (st.kind === 'treasure' && (spectator || st.phase === 'end')) for (const t of st.treasures) out.extras.push({ id: t.id, lat: t.lat, lng: t.lng, r: 4, color: t.taken ? '#5d6b63' : '#ffd23f', label: t.taken ? '' : (t.pts === 3 ? '💰' : '🪙') });
  return out;
}

// treasure helpers
export function nearestTreasure(st) {
  const ml = myLoc();
  if (!ml || !st.treasures) return null;
  let best = null;
  for (const t of st.treasures) if (!t.taken) { const d = distM(ml, t); if (!best || d < best.d) best = { ...t, d, b: bearing(ml, t) }; }
  return best;
}
export function heatLabel(d) {
  if (d == null) return { t: 'Nunggu GPS…', c: 'var(--muted)' };
  if (d < 18) return { t: '🔥 PANAS BANGET! Ambil!', c: '#ff4d4d' };
  if (d < 40) return { t: '🔥 Panas', c: '#ff7a1a' };
  if (d < 80) return { t: '♨️ Hangat', c: '#ffd23f' };
  if (d < 150) return { t: '🧊 Dingin', c: '#35d0ff' };
  return { t: '🥶 Dingin banget', c: '#4da3ff' };
}

void b64u; void pushAllRoster;
window.__game = { useGame, startGame, act, useSkill, endGame };
