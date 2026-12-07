import React, { useEffect, useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { BookOpen, Play, Shuffle, Check, Flag, X, Crown, Trophy } from 'lucide-react';
import { useStore, S, toast, isOnline, EMPTY } from '../store.js';
import { Avatar, Press, openSheet, confirmDialog } from '../components/ui.jsx';
import MapView from '../components/MapView.jsx';
import { GAMES, SKILLS, ROLE_SKILLS } from './catalog.js';
import { useGame, myRole, isAlive, startGame, endGame, clearGame, closeGame, act, useSkill, cooldownLeft, skillsFor, visibility, nearest, nearestTreasure, heatLabel, locOf, OPP } from './engine.js';
import { distM, fmtDist } from '../lib/location.js';
import { tapFx, sfx, buzz } from '../lib/sfx.js';

const mmss = ms => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
function useTick(ms = 500) { const [, f] = useState(0); useEffect(() => { const t = setInterval(() => f(x => x + 1), ms); return () => clearInterval(t); }, [ms]); }

// ---------------------------------------------------------------- how to play
export function HowSheet({ kind }) {
  const g = GAMES[kind];
  const roleSkills = Object.keys(g.roles).map(r => ({ r, skills: (require_skills(kind, r)) }));
  return (
    <>
      <h3>{g.emoji} Cara main {g.name}</h3>
      <div className="sheet-body">
        <ol className="how-list">{g.how.map((t, i) => <li key={i}>{t}</li>)}</ol>
        {roleSkills.filter(x => x.skills.length).map(({ r, skills }) => (
          <div key={r}>
            <div className="section-title">Skill {g.roles[r]}</div>
            <div className="list">
              {skills.map(k => <div className="row" key={k}><div className="skill-ico">{SKILLS[k].icon}</div><div className="grow"><div className="t1">{SKILLS[k].name}</div><div className="t2" style={{ whiteSpace: 'normal' }}>{SKILLS[k].desc} · jeda {SKILLS[k].cd} dtk</div></div></div>)}
            </div>
          </div>
        ))}
        <p className="muted" style={{ fontSize: 12.5, margin: '14px 2px' }}>Tips: main di tempat terbuka biar GPS akurat (±5–10 m). Di dalam rumah GPS bisa meleset jauh.</p>
      </div>
    </>
  );
}
function require_skills(kind, r) { return ROLE_SKILLS[`${kind}:${r}`] || []; }

// ---------------------------------------------------------------- setup
function SetupSheet({ gid, kind, close }) {
  const g = GAMES[kind];
  const members = useStore(s => s.members[gid] || EMPTY);
  useStore(s => s.pres);
  const myLoc = useStore(s => s.myLoc);
  const players = Object.values(members).filter(m => m.uid === S().profile.uid || isOnline(m.uid, m));
  const hunterRole = kind === 'hide' ? 'seeker' : kind === 'zombie' ? 'zombie' : null;
  const [hunters, setHunters] = useState(() => new Set());
  const [minutes, setMinutes] = useState(kind === 'zone' ? 8 : 10);
  const [hideSec, setHideSec] = useState(60);
  const [radius, setRadius] = useState(150);
  const [busy, setBusy] = useState(false);
  const toggle = uid => { tapFx(); setHunters(s => { const n = new Set(s); n.has(uid) ? n.delete(uid) : n.add(uid); return n; }); };
  async function go() {
    if (players.length < g.min) { sfx('error'); toast(`Butuh minimal ${g.min} pemain online`, 'err'); return; }
    let hs = [...hunters];
    if (hunterRole && !hs.length) hs = [players[Math.floor(Math.random() * players.length)].uid];
    if (hunterRole && hs.length >= players.length) { sfx('error'); toast('Harus ada yang jadi lawan', 'err'); return; }
    const other = kind === 'hide' ? 'hider' : kind === 'zombie' ? 'human' : 'player';
    const roles = Object.fromEntries(players.map(p => [p.uid, hs.includes(p.uid) ? hunterRole : other]));
    setBusy(true);
    try { await startGame(gid, kind, { roles, minutes, hideSec, radius }); close(); }
    catch (e) { sfx('error'); toast(e.message === 'NO_GPS' ? 'Nunggu GPS dulu ya (keluar ke tempat terbuka)' : 'Gagal mulai', 'err'); }
    setBusy(false);
  }
  return (
    <>
      <h3>{g.emoji} {g.name}</h3>
      <div className="sheet-body">
        {hunterRole && <>
          <div className="section-title">Pilih {g.roles[hunterRole]} (kosongin = acak)</div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {players.map(p => (
              <Press key={p.uid} className={`chip ${hunters.has(p.uid) ? 'on' : ''}`} style={{ height: 40 }} onClick={() => toggle(p.uid)}>
                <Avatar name={p.name} color={p.color} size={24} /> {p.name}{p.uid === S().profile.uid ? ' (kamu)' : ''}
              </Press>
            ))}
            <Press className="chip" style={{ height: 40 }} onClick={() => setHunters(new Set([players[Math.floor(Math.random() * players.length)].uid]))}><Shuffle size={15} /> Acak</Press>
          </div>
        </>}
        {!hunterRole && <div className="muted" style={{ fontSize: 13.5, marginTop: 6 }}>{players.length} pemain online ikut main.</div>}
        <div className="section-title">Lama main</div>
        <div className="chip-row">{[5, 8, 10, 15, 20].map(v => <Press key={v} className={`chip ${minutes === v ? 'on' : ''}`} onClick={() => setMinutes(v)}>{v} mnt</Press>)}</div>
        {kind === 'hide' && <>
          <div className="section-title">Waktu ngumpet</div>
          <div className="chip-row">{[30, 60, 90, 120].map(v => <Press key={v} className={`chip ${hideSec === v ? 'on' : ''}`} onClick={() => setHideSec(v)}>{v} dtk</Press>)}</div>
        </>}
        <div className="section-title">Luas area (dari posisi kamu)</div>
        <div className="chip-row">{[50, 100, 150, 250, 400].map(v => <Press key={v} className={`chip ${radius === v ? 'on' : ''}`} onClick={() => setRadius(v)}>{v} m</Press>)}</div>
        <p className="muted" style={{ fontSize: 12.5, margin: '10px 2px' }}>{myLoc ? `GPS kamu ±${Math.round(myLoc.acc)} m. ` : 'Nunggu GPS… '}Semua pemain mending kumpul dulu di dekat kamu.</p>
        <button className="btn primary block wiz-big" disabled={busy || !myLoc} onClick={go}><Play size={20} fill="currentColor" /> Mulai main</button>
        <div style={{ height: 8 }} />
      </div>
    </>
  );
}

// ---------------------------------------------------------------- lobby
function Lobby({ gid }) {
  return (
    <div className="scroll" style={{ paddingBottom: 'calc(var(--bottom) + 20px)' }}>
      <div className="pad game-grid">
        <p className="muted" style={{ fontSize: 13.5, gridColumn: '1 / -1', margin: '2px 2px 4px' }}>Game pakai lokasi asli. Ajak tim kumpul di luar, pilih game, terus main bareng!</p>
        {Object.entries(GAMES).map(([k, g], i) => (
          <motion.div key={k} className="card game-card" style={{ '--gc': g.color }} initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.05 }}>
            <div className="game-emoji">{g.emoji}</div>
            <b>{g.name}</b>
            <p>{g.tagline}</p>
            <div className="game-card-btns">
              <button className="btn secondary sm" onClick={() => { tapFx(); openSheet(HowSheet, { kind: k }); }}><BookOpen size={15} /> Cara main</button>
              <button className="btn primary sm" onClick={() => { tapFx(); openSheet(SetupSheet, { gid, kind: k }); }}><Play size={15} fill="currentColor" /> Main</button>
            </div>
          </motion.div>
        ))}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- results
function Results({ gid, st }) {
  const members = useStore(s => s.members[gid] || EMPTY);
  const g = GAMES[st.kind];
  const me = S().profile.uid;
  const name = uid => members[uid]?.name || 'Pemain';
  const rows = Object.keys(st.roles).sort((a, b) => (st.scores[b] || 0) - (st.scores[a] || 0));
  const winText = st.kind === 'hide' ? (st.winner === 'seeker' ? '🔍 Seeker menang!' : '🙈 Hider menang!')
    : st.kind === 'zombie' ? (st.winner === 'zombie' ? '🧟 Zombie menang!' : '🧍 Manusia selamat!')
    : `👑 ${name(st.winner)} menang!`;
  const iWon = st.kind === 'hide' || st.kind === 'zombie' ? (st.winner === st.roles[me] || (st.kind === 'zombie' && st.winner === 'human' && st.roles[me] === 'human')) : st.winner === me;
  useEffect(() => { if (iWon) { sfx('success'); buzz('success'); } }, []);
  return (
    <div className="scroll" style={{ paddingBottom: 'calc(var(--bottom) + 20px)' }}>
      <div className="pad" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <motion.div className="card result-hero" style={{ '--gc': g.color }} initial={{ scale: .85, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: 'spring', damping: 14 }}>
          <Trophy size={40} />
          <h2>{winText}</h2>
          <div className="muted">{iWon ? 'Kamu di tim pemenang 🎉' : 'Coba lagi ronde berikutnya!'}</div>
        </motion.div>
        <div className="list">
          {rows.map((uid, i) => (
            <div className="row" key={uid}>
              <b className="mono" style={{ width: 22, textAlign: 'center' }}>{i === 0 ? '👑' : i + 1}</b>
              <Avatar name={name(uid)} color={members[uid]?.color} size={38} />
              <div className="grow"><div className="t1">{name(uid)}{uid === me ? ' (kamu)' : ''}</div><div className="t2">{g.roles[st.roles[uid]] || ''}{st.caught?.[uid] ? ' · ketangkep' : ''}</div></div>
              <b style={{ fontFamily: 'var(--display)', fontSize: 18 }}>{st.scores[uid] || 0}</b>
            </div>
          ))}
        </div>
        <div className="card" style={{ padding: 12, fontSize: 13 }}>{(st.log || []).slice(-8).map((l, i) => <div key={i} className="muted">• {l.text}</div>)}</div>
        <div style={{ display: 'flex', gap: 10 }}>
          <button className="btn secondary" style={{ flex: 1 }} onClick={() => { tapFx(); st.host === me ? clearGame(gid) : closeGame(gid); }}>Tutup</button>
          {st.host === me && <button className="btn primary" style={{ flex: 1 }} onClick={() => { tapFx(); clearGame(gid).then(() => openSheet(SetupSheet, { gid, kind: st.kind })); }}><Play size={16} fill="currentColor" /> Main lagi</button>}
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- live game
function SkillBtn({ gid, k }) {
  const left = cooldownLeft(gid, k);
  const sk = SKILLS[k];
  const pct = left / (sk.cd * 1000);
  return (
    <button className="skill" disabled={left > 0} onClick={() => useSkill(gid, k)} title={sk.desc}>
      <span className="skill-ico">{sk.icon}</span>
      <span className="skill-name">{left > 0 ? `${Math.ceil(left / 1000)}s` : sk.name}</span>
      {left > 0 && <span className="skill-cd" style={{ height: `${pct * 100}%` }} />}
    </button>
  );
}

function Live({ gid, st }) {
  useTick(500);
  const membersObj = useStore(s => s.members[gid] || EMPTY);
  const myLoc = useStore(s => s.myLoc);
  const hud = useGame(s => s.hud[gid] || EMPTY);
  useStore(s => s.pres);
  const me = S().profile.uid;
  const role = myRole(st);
  const g = GAMES[st.kind];
  const now = Date.now();
  const alive = isAlive(st, me);
  const people = useMemo(() => Object.values(membersObj).filter(c => c.uid !== me && st.roles[c.uid]).map(c => ({ key: c.uid, uid: c.uid, gid, card: c })), [membersObj, st]);
  const vis = visibility(gid, st, people);
  const hiding = st.phase === 'hiding';
  const timer = hiding ? st.hideEnd - now : st.endAt - now;
  const count = r => Object.entries(st.roles).filter(([u, x]) => x === r && isAlive(st, u)).length;
  const names = uid => membersObj[uid]?.name || 'Pemain';

  // main action
  let action = null;
  if (st.phase === 'play' && alive) {
    if (st.kind === 'hide' && role === 'seeker') {
      const n = nearest(gid, st, false);
      const ok = n && n.d <= Math.min(35, Math.max(15, (myLoc?.acc || 10) + (n.acc || 10)));
      action = <button className={`btn block game-act ${ok ? 'primary' : 'secondary'}`} disabled={!ok} onClick={() => { act(gid, { a: 'catch', target: n.uid }); sfx('confirm'); buzz('heavy'); }}>🖐️ {ok ? 'TANGKAP!' : 'Belum ada hider di deket kamu'}</button>;
    } else if (st.kind === 'hide' && role === 'hider') {
      action = <button className="btn block secondary game-act" onClick={async () => { if (await confirmDialog({ title: 'Kamu ketemu?', text: 'Pencet kalau seeker udah nemuin kamu.', ok: 'Iya, ketangkep' })) act(gid, { a: 'caught' }); }}>😵 Aku ketangkep</button>;
    } else if (st.kind === 'zombie' && role === 'zombie') {
      const n = nearest(gid, st, false);
      const ok = n && n.d <= Math.min(35, Math.max(15, (myLoc?.acc || 10) + (n.acc || 10)));
      action = <button className={`btn block game-act ${ok ? 'primary' : 'secondary'}`} disabled={!ok} onClick={() => { act(gid, { a: 'bite', target: n.uid }); sfx('confirm'); buzz('heavy'); }}>🧟 {ok ? 'GIGIT!' : 'Belum ada manusia di deket'}</button>;
    } else if (st.kind === 'treasure') {
      const t = nearestTreasure(st);
      const ok = t && t.d <= Math.max(18, Math.min(35, myLoc?.acc || 10));
      action = <button className={`btn block game-act ${ok ? 'primary' : 'secondary'}`} disabled={!ok} onClick={() => { act(gid, { a: 'take', tid: t.id }); sfx('success'); buzz('success'); }}>💰 {ok ? 'AMBIL HARTA!' : 'Cari yang panas…'}</button>;
    }
  }

  // HUD info line
  const info = [];
  if (st.kind === 'hide' && role === 'hider' && alive) { const n = nearest(gid, st, false); if (n) info.push(<span key="s">🔍 Seeker ±{Math.round(n.d / 10) * 10} m dari kamu</span>); }
  if (st.kind === 'zombie' && role === 'human') { const n = nearest(gid, st, false); if (n) info.push(<span key="z" style={{ color: n.d < 40 ? 'var(--danger)' : undefined }}>🧟 Zombie terdekat ±{Math.round(n.d / 5) * 5} m</span>); }
  if (hud.radar && hud.radar.until > now) info.push(<span key="r">📡 {hud.radar.d != null ? `Lawan terdekat ±${hud.radar.d} m` : 'Radar nggak nemu siapa-siapa'}</span>);
  if (hud.hotcold && hud.hotcold.until > now) info.push(<span key="h">{hud.hotcold.trend > 0 ? '🔥 Makin deket!' : hud.hotcold.trend < 0 ? '🧊 Makin jauh…' : '… jalan dulu biar kebaca'} ({mmss(hud.hotcold.until - now)})</span>);
  if (st.kind === 'treasure' && st.phase === 'play') {
    const t = nearestTreasure(st);
    const h = heatLabel(t?.d);
    info.push(<span key="t" style={{ color: h.c, fontWeight: 800 }}>{h.t}</span>);
    if (hud.scanUntil > now && t) info.push(<span key="sc">🧭 Harta {Math.round(t.d)} m <span className="dir-arrow" style={{ transform: `rotate(${t.b}deg)` }}>↑</span> (dari utara)</span>);
    info.push(<span key="left">Sisa harta: {st.treasures.filter(x => !x.taken).length}</span>);
  }
  if (st.kind === 'zone' && myLoc && st.zone) { const d = distM(myLoc, st.zone); info.push(<span key="zn" style={{ color: d <= st.zone.r ? 'var(--green)' : undefined, fontWeight: 700 }}>{d <= st.zone.r ? '👑 Kamu di zona! +1/5 dtk' : `Zona ${Math.round(d)} m`} · pindah {mmss(st.zone.until - now)}</span>); }
  if (hud.silentUntil > now) info.push(<span key="sl">🤫 Mode diem {mmss(hud.silentUntil - now)}</span>);
  if (hud.peekUntil > now) info.push(<span key="pk">👀 Ngintip {mmss(hud.peekUntil - now)}</span>);

  const eaves = hud.eavesdrop && hud.eavesdrop.until > now;
  const listening = hud.listening > now;
  const skills = alive ? skillsFor(st) : [];
  const roleLabel = role ? g.roles[role] : 'Penonton';

  return (
    <div className="game-live">
      <div className="game-hud" style={{ '--gc': g.color }}>
        <div className="role-chip">{g.emoji} {alive ? roleLabel : 'Ketangkep (nonton)'}</div>
        <div className="game-timer"><small>{hiding ? (st.kind === 'hide' ? 'Ngumpet' : 'Kabur') : 'Sisa'}</small>{mmss(timer)}</div>
        <div className="role-chip" style={{ background: 'var(--surface2)' }}>
          {st.kind === 'hide' ? `🙈 ${count('hider')} sisa` : st.kind === 'zombie' ? `🧍${count('human')} 🧟${count('zombie')}` : `⭐ ${st.scores[me] || 0}`}
        </div>
      </div>
      <AnimatePresence>
        {eaves && <motion.div className="game-banner danger" initial={{ y: -10, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ opacity: 0 }}>{hud.eavesdrop.silent ? '🤫 Lawan nyoba nguping, kamu kebal!' : `👂 Lawan lagi nguping mic kamu! Diem… ${mmss(hud.eavesdrop.until - now)}`}</motion.div>}
        {listening && <motion.div className="game-banner" initial={{ y: -10, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ opacity: 0 }}>👂 Nguping… dengerin baik-baik {hud.clips ? `(${hud.clips} suara masuk)` : ''}</motion.div>}
      </AnimatePresence>
      <div className="game-map">
        <MapView people={vis.people} extras={vis.extras} fitKey={st.id} onSelect={() => {}} noTrails />
        {hiding && role === 'seeker' && (
          <div className="blindfold"><div style={{ fontSize: 56 }}>🙈</div><h2>Merem &amp; hitung!</h2><div className="game-timer big">{mmss(timer)}</div><p>Hider lagi ngumpet. Jangan ngintip ya!</p></div>
        )}
        {hiding && st.kind === 'zombie' && role === 'zombie' && (
          <div className="blindfold"><div style={{ fontSize: 56 }}>🧟</div><h2>Tunggu dulu…</h2><div className="game-timer big">{mmss(timer)}</div><p>Manusia lagi kabur.</p></div>
        )}
        {info.length > 0 && <div className="game-info">{info}</div>}
      </div>
      <div className="game-bottom">
        {skills.length > 0 && <div className="skill-row">{skills.map(k => <SkillBtn key={k} gid={gid} k={k} />)}</div>}
        {action}
        <div className="game-log">{(st.log || []).slice(-2).reverse().map((l, i) => <span key={i}>• {l.text}</span>)}</div>
        <div style={{ display: 'flex', gap: 8 }}>
          {st.host === me ? <button className="btn ghost sm" onClick={async () => { if (await confirmDialog({ title: 'Akhiri game?', ok: 'Akhiri', danger: true })) endGame(gid); }}><Flag size={15} /> Akhiri game</button>
            : <button className="btn ghost sm" onClick={() => closeGame(gid)}><X size={15} /> Keluar</button>}
          <span style={{ flex: 1 }} />
          <button className="btn ghost sm" onClick={() => openSheet(HowSheet, { kind: st.kind })}><BookOpen size={15} /> Cara main</button>
        </div>
      </div>
    </div>
  );
}

export default function GameTab({ gid }) {
  const st = useGame(s => s.games[gid]);
  if (!st) return <Lobby gid={gid} />;
  if (st.phase === 'end') return <Results gid={gid} st={st} />;
  return <Live gid={gid} st={st} />;
}
void Crown; void Check; void locOf; void OPP; void fmtDist;
