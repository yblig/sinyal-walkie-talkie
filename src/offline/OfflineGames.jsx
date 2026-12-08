import React, { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { ArrowLeft, Play, BookOpen, WifiOff, RotateCcw, Check, SkipForward, Eye, Minus, Plus, Moon } from 'lucide-react';
import { Press, openSheet } from '../components/ui.jsx';
import { nav } from '../nav.js';
import { tapFx, sfx, buzz } from '../lib/sfx.js';
import { synth, keepAwake } from './synth.js';
import { BOMB_TOPICS, SPY_PACKS, CHARADE_PACKS } from './words.js';
import { storage } from '../lib/storage.js';

export const OFFLINE = {
  bunyi: { name: 'Petak Umpet Bunyi', emoji: '🦗', color: '#3ddc84', tag: 'HP hider bunyi jangkrik. Seeker nyari pakai kuping.', players: '2+ HP',
    how: ['Semua buka game ini di HP masing-masing. Nggak perlu internet atau GPS.', 'Seeker pilih "Aku Seeker", hider pilih "Aku Hider". Atur waktu ngumpet yang sama.', 'Pencet Mulai barengan. Seeker merem sampai hitungan habis.', 'Habis itu HP hider bunyi jangkrik/siul acak. Makin lama makin sering & makin keras!', 'Seeker cari sumber suaranya. Hider yang ketemu pencet "Aku ketemu" biar HP-nya diem.', 'Mode Layar Gelap bikin HP hider nggak nyala, biar nggak ketahuan dari cahaya.'] },
  bom: { name: 'Bom Waktu', emoji: '💣', color: '#ff4d4d', tag: '1 HP dioper. Sebutin jawaban sesuai tema, bom meledak acak!', players: '3+ orang · 1 HP',
    how: ['Duduk melingkar, 1 HP aja.', 'Pencet Mulai: muncul tema, misal "Nama buah".', 'Yang pegang HP sebutin 1 jawaban, terus oper HP ke sebelahnya.', 'Nggak boleh ngulang jawaban. Bom bunyi tik-tik makin cepet.', 'Bom meledak di waktu acak. Yang lagi pegang HP kalah ronde itu!'] },
  spy: { name: 'Siapa Penyusup', emoji: '🕵️', color: '#b678ff', tag: 'Semua dapet kata rahasia, kecuali penyusup. Cari dia!', players: '3–12 orang · 1 HP',
    how: ['Atur jumlah pemain & tema, terus HP digilir.', 'Tiap orang tap buat liat kata rahasianya, terus tutup lagi sebelum dioper.', 'Satu orang jadi PENYUSUP dan dapet kata yang mirip tapi beda (atau nggak dapet kata).', 'Gantian jelasin kata kalian pakai 1 kalimat tanpa nyebut katanya.', 'Pas waktu diskusi habis, voting siapa penyusupnya. Ketahuan = warga menang!'] },
  gaya: { name: 'Tebak Gaya', emoji: '🙆', color: '#ffd23f', tag: 'HP di jidat, temen meragain. Miringin HP buat jawab.', players: '2+ orang · 1 HP',
    how: ['Pilih tema, pencet Mulai, taruh HP di jidat (layar ngadep temen).', 'Temen meragain kata di layar tanpa ngomong katanya.', 'Bener? Miringin HP ke bawah (atau tap BENER).', 'Mau lewat? Miringin HP ke atas (atau tap LEWAT).', '60 detik per ronde. Kumpulin poin sebanyak-banyaknya!'] }
};

export function OfflineHow({ kind }) {
  const g = OFFLINE[kind];
  return (<><h3>{g.emoji} Cara main {g.name}</h3><div className="sheet-body"><ol className="how-list">{g.how.map((t, i) => <li key={i}>{t}</li>)}</ol><div style={{ height: 14 }} /></div></>);
}

// ---------------------------------------------------------------- list (used in the Game tab)
export function OfflineList() {
  return (
    <div className="game-grid">
      {Object.entries(OFFLINE).map(([k, g], i) => (
        <motion.div key={k} className="card game-card" style={{ '--gc': g.color }} initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.05 }}>
          <div className="game-emoji">{g.emoji}</div>
          <b>{g.name}</b>
          <div className="offline-tag"><WifiOff size={11} /> Tanpa internet · {g.players}</div>
          <p>{g.tag}</p>
          <div className="game-card-btns">
            <button className="btn secondary sm" onClick={() => { tapFx(); openSheet(OfflineHow, { kind: k }); }}><BookOpen size={15} /> Cara main</button>
            <button className="btn primary sm" onClick={() => { tapFx(); nav.push('offline', { kind: k }); }}><Play size={15} fill="currentColor" /> Main</button>
          </div>
        </motion.div>
      ))}
    </div>
  );
}

const mmss = s => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.max(0, Math.ceil(s)) % 60).padStart(2, '0')}`;
function Stepper({ value, set: setV, min, max, step = 1, fmt = v => v }) {
  return (
    <div className="off-stepper">
      <Press onClick={() => setV(Math.max(min, value - step))}><Minus size={18} /></Press>
      <b>{fmt(value)}</b>
      <Press onClick={() => setV(Math.min(max, value + step))}><Plus size={18} /></Press>
    </div>
  );
}

// ---------------------------------------------------------------- 1. Petak Umpet Bunyi
function Bunyi() {
  const [role, setRole] = useState(null);
  const [hide, setHide] = useState(60);
  const [mins, setMins] = useState(10);
  const [dark, setDark] = useState(true);
  const [phase, setPhase] = useState('setup'); // setup | hiding | play | found | end
  const [t, setT] = useState(0);
  const [found, setFound] = useState(0);
  const [chirps, setChirps] = useState(0);
  const start = useRef(0), next = useRef(0);
  useEffect(() => () => keepAwake(false), []);
  useEffect(() => {
    if (phase !== 'hiding' && phase !== 'play') return;
    const iv = setInterval(() => {
      const el = (Date.now() - start.current) / 1000;
      if (phase === 'hiding') {
        const left = hide - el; setT(left);
        if (left <= 5 && left > 0 && Math.abs(left - Math.round(left)) < 0.13) synth.tick(true);
        if (left <= 0) { start.current = Date.now(); next.current = Date.now() + 8000; setPhase('play'); synth.whistle(1); buzz('heavy'); }
      } else {
        const left = mins * 60 - el; setT(left);
        if (left <= 0) { setPhase('end'); synth.fanfare(); return; }
        if (role === 'hider' && Date.now() >= next.current) {
          const prog = Math.min(1, el / (mins * 60));
          Math.random() < 0.65 ? synth.chirp(0.6 + prog * 0.4) : synth.whistle(0.5 + prog * 0.5);
          setChirps(c => c + 1);
          const gap = (40 - prog * 30) * (0.6 + Math.random() * 0.8);  // ~40s → ~10s
          next.current = Date.now() + gap * 1000;
        }
      }
    }, 120);
    return () => clearInterval(iv);
  }, [phase, role]);
  const go = () => { tapFx(); start.current = Date.now(); setPhase('hiding'); setFound(0); setChirps(0); keepAwake(true); sfx('ptt_down'); };
  if (phase === 'setup') return (
    <div className="off-body">
      <div className="off-roles">
        <Press className={`off-role ${role === 'hider' ? 'on' : ''}`} onClick={() => setRole('hider')}><span>🦗</span><b>Aku Hider</b><small>HP-ku bunyi, aku ngumpet</small></Press>
        <Press className={`off-role ${role === 'seeker' ? 'on' : ''}`} onClick={() => setRole('seeker')}><span>🔍</span><b>Aku Seeker</b><small>Aku merem & nyari</small></Press>
      </div>
      <div className="off-field"><span>Waktu ngumpet</span><Stepper value={hide} set={setHide} min={15} max={300} step={15} fmt={v => `${v} dtk`} /></div>
      <div className="off-field"><span>Lama nyari</span><Stepper value={mins} set={setMins} min={3} max={30} fmt={v => `${v} mnt`} /></div>
      {role === 'hider' && <Press className={`off-field ${dark ? 'on' : ''}`} onClick={() => setDark(d => !d)}><span><Moon size={16} /> Layar gelap pas ngumpet</span><b>{dark ? 'Nyala' : 'Mati'}</b></Press>}
      <p className="muted" style={{ fontSize: 13, textAlign: 'center' }}>Pastikan semua pakai waktu yang sama & pencet Mulai barengan.</p>
      <button className="btn primary block wiz-big" disabled={!role} onClick={go}><Play size={20} fill="currentColor" /> Mulai</button>
    </div>
  );
  if (phase === 'end') return (
    <div className="off-body center">
      <div className="off-big-emoji">🏁</div><h2>Waktu habis!</h2>
      {role === 'seeker' ? <p className="muted">Kamu nemu {found} hider</p> : <p className="muted">HP kamu bunyi {chirps}x. Kamu {phase === 'found' ? 'ketemu' : 'selamat'}!</p>}
      <button className="btn primary block wiz-big" onClick={() => setPhase('setup')}><RotateCcw size={18} /> Main lagi</button>
    </div>
  );
  if (role === 'seeker') return (
    <div className={`off-body center ${phase === 'hiding' ? 'off-black' : ''}`}>
      {phase === 'hiding' ? <><div className="off-big-emoji">🙈</div><h2>Merem & hitung!</h2><div className="off-count">{Math.ceil(t)}</div><p>Hider lagi ngumpet…</p></>
        : <>
          <div className="off-big-emoji">🔍</div><h2>Cari bunyinya!</h2><div className="off-count small">{mmss(t)}</div>
          <p className="muted">Dengerin suara jangkrik & siulan dari HP hider.</p>
          <div className="off-field" style={{ width: '100%' }}><span>Hider ketemu</span><Stepper value={found} set={v => { if (v > found) { synth.correct(); buzz('success'); } setFound(v); }} min={0} max={20} /></div>
          <button className="btn secondary block" onClick={() => { setPhase('end'); synth.fanfare(); }}>Selesai</button>
        </>}
    </div>
  );
  return (
    <div className={`off-body center ${dark && phase === 'play' ? 'off-black' : ''}`} onClick={() => dark && tapFx()}>
      {phase === 'hiding' ? <><div className="off-big-emoji">🏃</div><h2>Ngumpet sekarang!</h2><div className="off-count">{Math.ceil(t)}</div><p>HP mulai bunyi pas waktu habis.</p></>
        : <>
          <div className="off-big-emoji" style={{ opacity: dark ? 0.15 : 1 }}>🦗</div>
          <h2 style={{ opacity: dark ? 0.25 : 1 }}>{mmss(t)}</h2>
          <p style={{ opacity: dark ? 0.25 : 0.7 }}>HP kamu bunyi {chirps}x. Diem jangan ketahuan!</p>
          <button className="btn danger block wiz-big" style={{ opacity: dark ? 0.55 : 1 }} onClick={e => { e.stopPropagation(); setPhase('end'); sfx('error'); buzz('heavy'); }}>😵 Aku ketemu</button>
        </>}
    </div>
  );
}

// ---------------------------------------------------------------- 2. Bom Waktu
function Bom() {
  const [phase, setPhase] = useState('ready'); // ready | ticking | boom
  const [topic, setTopic] = useState('');
  const [round, setRound] = useState(0);
  const fuse = useRef(0), t0 = useRef(0);
  const [, force] = useState(0);
  useEffect(() => () => keepAwake(false), []);
  useEffect(() => {
    if (phase !== 'ticking') return;
    let alive = true, last = 0;
    const loop = () => {
      if (!alive) return;
      const el = Date.now() - t0.current, p = el / fuse.current;
      const gap = 900 - p * 750;
      if (Date.now() - last > gap) { last = Date.now(); synth.tick(p > 0.6); buzz('tap'); force(x => x + 1); }
      if (el >= fuse.current) { setPhase('boom'); synth.boom(); buzz('heavy'); setTimeout(() => buzz('heavy'), 250); return; }
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
    return () => { alive = false; };
  }, [phase]);
  const go = () => {
    setTopic(BOMB_TOPICS[Math.floor(Math.random() * BOMB_TOPICS.length)]);
    fuse.current = (18 + Math.random() * 40) * 1000; t0.current = Date.now();
    setRound(r => r + 1); setPhase('ticking'); keepAwake(true); sfx('ptt_down');
  };
  const p = phase === 'ticking' ? Math.min(1, (Date.now() - t0.current) / fuse.current) : 0;
  return (
    <div className={`off-body center ${phase === 'boom' ? 'off-boom' : ''}`}>
      {phase === 'ready' && <><div className="off-big-emoji">💣</div><h2>Siap oper-operan?</h2><p className="muted">Pencet Mulai, sebutin jawaban sesuai tema, terus oper HP!</p><button className="btn primary block wiz-big" onClick={go}><Play size={20} fill="currentColor" /> Mulai</button></>}
      {phase === 'ticking' && <>
        <motion.div className="off-big-emoji" animate={{ scale: [1, 1.12 + p * 0.25, 1], rotate: [0, -6, 6, 0] }} transition={{ repeat: Infinity, duration: 0.9 - p * 0.6 }}>💣</motion.div>
        <div className="off-topic">{topic}</div>
        <p className="muted">Sebutin 1 jawaban → oper HP!</p>
        <div className="fuse"><span style={{ width: `${(1 - p) * 100}%` }} /></div>
        <button className="btn secondary" onClick={() => { tapFx(); setTopic(BOMB_TOPICS[Math.floor(Math.random() * BOMB_TOPICS.length)]); }}><SkipForward size={16} /> Ganti tema</button>
      </>}
      {phase === 'boom' && <><motion.div className="off-big-emoji" initial={{ scale: 0.2 }} animate={{ scale: [0.2, 1.6, 1.2] }}>💥</motion.div><h2>DUAAR!</h2><p>Yang lagi pegang HP kalah ronde {round}!</p><button className="btn block wiz-big" style={{ background: '#fff', color: '#5a0d0d' }} onClick={go}><RotateCcw size={18} /> Ronde baru</button></>}
    </div>
  );
}

// ---------------------------------------------------------------- 3. Siapa Penyusup
function Spy() {
  const [n, setN] = useState(() => storage.get('spyN', 5));
  const [pack, setPack] = useState('Makanan');
  const [blank, setBlank] = useState(false);
  const [phase, setPhase] = useState('setup'); // setup | pass | show | talk | vote | reveal
  const [i, setI] = useState(0);
  const [game, setGame] = useState(null);
  const [left, setLeft] = useState(0);
  const [pick, setPick] = useState(null);
  useEffect(() => { if (phase !== 'talk') return; const iv = setInterval(() => setLeft(l => { if (l <= 1) { clearInterval(iv); synth.whistle(0.8); setPhase('vote'); return 0; } return l - 1; }), 1000); return () => clearInterval(iv); }, [phase]);
  const go = () => {
    storage.set('spyN', n);
    const pair = SPY_PACKS[pack][Math.floor(Math.random() * SPY_PACKS[pack].length)];
    setGame({ word: pair[0], spyWord: blank ? null : pair[1], spy: Math.floor(Math.random() * n), first: Math.floor(Math.random() * n) });
    setI(0); setPick(null); setPhase('pass'); tapFx();
  };
  if (phase === 'setup') return (
    <div className="off-body">
      <div className="off-field"><span>Jumlah pemain</span><Stepper value={n} set={setN} min={3} max={12} /></div>
      <div className="off-sec">Tema</div>
      <div className="chip-row">{Object.keys(SPY_PACKS).map(k => <Press key={k} className={`chip ${pack === k ? 'on' : ''}`} onClick={() => setPack(k)}>{k}</Press>)}</div>
      <Press className={`off-field ${blank ? 'on' : ''}`} onClick={() => setBlank(b => !b)}><span>Penyusup nggak dapet kata (lebih susah)</span><b>{blank ? 'Ya' : 'Tidak'}</b></Press>
      <button className="btn primary block wiz-big" onClick={go}><Play size={20} fill="currentColor" /> Mulai</button>
    </div>
  );
  if (phase === 'pass') return (
    <div className="off-body center">
      <div className="off-big-emoji">📱</div><h2>Kasih HP ke Pemain {i + 1}</h2><p className="muted">Jangan ada yang ngintip!</p>
      <button className="btn primary block wiz-big" onClick={() => { synth.reveal(); setPhase('show'); }}><Eye size={20} /> Aku Pemain {i + 1}, liat kata</button>
    </div>
  );
  if (phase === 'show') {
    const spy = i === game.spy;
    return (
      <div className="off-body center">
        <div className="off-sec">Kata rahasia kamu</div>
        <motion.div className="off-word" initial={{ rotateX: 90 }} animate={{ rotateX: 0 }}>{spy && !game.spyWord ? '🕵️ Kamu PENYUSUP' : spy ? game.spyWord : game.word}</motion.div>
        {spy && !game.spyWord && <p className="muted">Pura-pura tau katanya ya!</p>}
        <button className="btn secondary block wiz-big" onClick={() => { tapFx(); if (i + 1 < n) { setI(i + 1); setPhase('pass'); } else { setLeft(Math.max(90, n * 30)); setPhase('talk'); synth.whistle(0.6); } }}>Udah, tutup & oper</button>
      </div>
    );
  }
  if (phase === 'talk') return (
    <div className="off-body center">
      <div className="off-big-emoji">🗣️</div><h2>Waktunya ngobrol</h2>
      <p className="muted">Mulai dari Pemain {game.first + 1}. Tiap orang jelasin katanya pakai 1 kalimat.</p>
      <div className="off-count small">{mmss(left)}</div>
      <button className="btn primary block wiz-big" onClick={() => { tapFx(); setPhase('vote'); }}>Langsung voting</button>
    </div>
  );
  if (phase === 'vote') return (
    <div className="off-body">
      <h2 style={{ textAlign: 'center' }}>Siapa penyusupnya?</h2>
      <div className="vote-grid">{Array.from({ length: n }, (_, k) => <Press key={k} className={`vote ${pick === k ? 'on' : ''}`} onClick={() => setPick(k)}>Pemain {k + 1}</Press>)}</div>
      <button className="btn primary block wiz-big" disabled={pick == null} onClick={() => { setPhase('reveal'); pick === game.spy ? synth.fanfare() : synth.boom(); buzz('heavy'); }}>Buka jawaban</button>
    </div>
  );
  return (
    <div className="off-body center">
      <div className="off-big-emoji">{pick === game.spy ? '🎉' : '😈'}</div>
      <h2>{pick === game.spy ? 'Warga menang!' : 'Penyusup menang!'}</h2>
      <p>Penyusupnya <b>Pemain {game.spy + 1}</b></p>
      <p className="muted">Kata warga: <b>{game.word}</b>{game.spyWord ? <> · kata penyusup: <b>{game.spyWord}</b></> : null}</p>
      <button className="btn primary block wiz-big" onClick={go}><RotateCcw size={18} /> Ronde baru</button>
      <button className="btn ghost block" onClick={() => setPhase('setup')}>Ganti pengaturan</button>
    </div>
  );
}

// ---------------------------------------------------------------- 4. Tebak Gaya
function Gaya() {
  const [pack, setPack] = useState('Hewan');
  const [phase, setPhase] = useState('setup'); // setup | count | play | end
  const [words, setWords] = useState([]);
  const [idx, setIdx] = useState(0);
  const [res, setRes] = useState([]);
  const [left, setLeft] = useState(60);
  const [flash, setFlash] = useState(null);
  const tiltLock = useRef(false);
  useEffect(() => () => keepAwake(false), []);
  const answer = ok => {
    if (phase !== 'play') return;
    ok ? synth.correct() : synth.pass(); buzz(ok ? 'success' : 'light');
    setFlash(ok ? 'ok' : 'pass'); setTimeout(() => setFlash(null), 450);
    setRes(r => [...r, { w: words[idx], ok }]); setIdx(i => i + 1);
  };
  const ansRef = useRef(answer); ansRef.current = answer;
  useEffect(() => {
    if (phase !== 'play') return;
    const on = e => {
      const g = e.gamma, b = e.beta;
      // phone held sideways on the forehead: tilting the screen down ≈ |beta| grows towards ±180 / gamma flips
      const v = Math.abs(g ?? 0) > 0 ? g : b;
      if (v == null) return;
      if (!tiltLock.current && (v > 55 || v < -55) && Math.abs(v) < 89) {
        tiltLock.current = true; ansRef.current(v < 0 ? true : false);
        setTimeout(() => { tiltLock.current = false; }, 1100);
      }
    };
    window.addEventListener('deviceorientation', on);
    const iv = setInterval(() => setLeft(l => { if (l <= 1) { clearInterval(iv); setPhase('end'); synth.fanfare(); return 0; } if (l <= 6) synth.tick(true); return l - 1; }), 1000);
    return () => { window.removeEventListener('deviceorientation', on); clearInterval(iv); };
  }, [phase]);
  const go = async () => {
    try { if (typeof DeviceOrientationEvent?.requestPermission === 'function') await DeviceOrientationEvent.requestPermission(); } catch { /* ignore */ }
    const list = [...CHARADE_PACKS[pack]].sort(() => Math.random() - 0.5);
    setWords(list); setIdx(0); setRes([]); setLeft(60); setPhase('count'); keepAwake(true);
    let c = 3; synth.tick(); const iv = setInterval(() => { c--; if (c <= 0) { clearInterval(iv); synth.whistle(0.7); setPhase('play'); } else synth.tick(); }, 900);
  };
  if (phase === 'setup') return (
    <div className="off-body">
      <div className="off-sec">Pilih tema</div>
      <div className="chip-row">{Object.keys(CHARADE_PACKS).map(k => <Press key={k} className={`chip ${pack === k ? 'on' : ''}`} onClick={() => setPack(k)}>{k}</Press>)}</div>
      <p className="muted" style={{ fontSize: 13.5, lineHeight: 1.5 }}>Taruh HP di jidat, layar ngadep temen. Miring ke bawah = BENER, miring ke atas = LEWAT. Bisa juga tap tombol.</p>
      <button className="btn primary block wiz-big" onClick={go}><Play size={20} fill="currentColor" /> Mulai (60 detik)</button>
    </div>
  );
  if (phase === 'count') return <div className="off-body center"><div className="off-big-emoji">🙆</div><h2>Taruh HP di jidat!</h2></div>;
  if (phase === 'end') {
    const score = res.filter(r => r.ok).length;
    return (
      <div className="off-body center">
        <div className="off-big-emoji">🏆</div><h2>{score} poin!</h2>
        <div className="gaya-res">{res.map((r, k) => <span key={k} className={r.ok ? 'ok' : ''}>{r.ok ? '✓' : '–'} {r.w}</span>)}</div>
        <button className="btn primary block wiz-big" onClick={go}><RotateCcw size={18} /> Main lagi</button>
        <button className="btn ghost block" onClick={() => setPhase('setup')}>Ganti tema</button>
      </div>
    );
  }
  return (
    <div className={`off-body center gaya-play ${flash ? 'flash-' + flash : ''}`}>
      <div className="off-count small">{left}</div>
      <AnimatePresence mode="wait"><motion.div key={idx} className="gaya-word" initial={{ scale: .6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }}>{words[idx % words.length]}</motion.div></AnimatePresence>
      <div style={{ display: 'flex', gap: 10, width: '100%' }}>
        <button className="btn secondary wiz-big" style={{ flex: 1 }} onClick={() => answer(false)}><SkipForward size={20} /> LEWAT</button>
        <button className="btn primary wiz-big" style={{ flex: 1 }} onClick={() => answer(true)}><Check size={22} /> BENER</button>
      </div>
    </div>
  );
}

const COMP = { bunyi: Bunyi, bom: Bom, spy: Spy, gaya: Gaya };
export default function OfflineGame({ kind }) {
  const g = OFFLINE[kind];
  const C = COMP[kind];
  return (
    <>
      <div className="header">
        <button className="icon-btn" onClick={() => { sfx('back'); nav.pop(); }}><ArrowLeft size={20} /></button>
        <div className="title"><h2>{g.emoji} {g.name}</h2><div className="sub"><WifiOff size={12} /> Jalan tanpa internet</div></div>
        <button className="icon-btn" onClick={() => { tapFx(); openSheet(OfflineHow, { kind }); }}><BookOpen size={19} /></button>
      </div>
      <div className="scroll" style={{ display: 'flex', flexDirection: 'column' }}><C /></div>
    </>
  );
}
