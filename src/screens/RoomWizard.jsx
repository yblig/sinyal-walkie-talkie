import React, { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { ArrowLeft, Footprints, Wifi, Check, CornerDownRight, Play, Minus, Plus, Smartphone, RotateCcw } from 'lucide-react';
import { useStore, S, toast } from '../store.js';
import { RoomIcon } from '../components/PlanCanvas.jsx';
import { Press } from '../components/ui.jsx';
import { ROOM_TYPES, startWalk, placeRoom, wifiAvailable } from '../lib/rooms.js';
import { savePlan, ensurePlan } from '../service.js';
import { requestLocationPermission } from '../lib/location.js';
import { randId } from '../lib/crypto.js';
import { nav } from '../nav.js';
import { sfx, buzz, tapFx } from '../lib/sfx.js';

const fmt = v => (Math.round(v * 10) / 10).toString().replace('.', ',');

function Stepper({ label, value, onChange }) {
  return (
    <div style={{ flex: 1 }}>
      <div className="muted" style={{ fontSize: 13, fontWeight: 600, marginBottom: 6 }}>{label}</div>
      <div style={{ display: 'flex', alignItems: 'center', background: 'var(--surface2)', border: '1px solid var(--line2)', borderRadius: 16, height: 56 }}>
        <Press style={{ width: 54, height: 54, display: 'grid', placeItems: 'center' }} onClick={() => onChange(Math.max(1, value - 0.5))}><Minus size={20} /></Press>
        <b className="mono" style={{ flex: 1, textAlign: 'center', fontSize: 18 }}>{fmt(value)} m</b>
        <Press style={{ width: 54, height: 54, display: 'grid', placeItems: 'center' }} onClick={() => onChange(Math.min(30, value + 0.5))}><Plus size={20} /></Press>
      </div>
    </div>
  );
}

// Guided, big-button flow: pick room → walk wall 1 → walk wall 2 → save.
export default function RoomWizard({ gid, planId: initialPlanId }) {
  const [step, setStep] = useState('pick');   // pick | ready | wall1 | wall2 | done
  const [type, setType] = useState(null);
  const [live, setLive] = useState({ segM: 0, samples: 0, aps: 0, segments: [] });
  const [size, setSize] = useState({ w: 3, h: 3 });
  const [samples, setSamples] = useState([]);
  const [count, setCount] = useState(0);
  const walk = useRef(null);
  const plan = useStore(s => (initialPlanId ? s.plans[initialPlanId] : null));

  useEffect(() => () => walk.current?.cancel(), []);

  function roomName(t) {
    const label = ROOM_TYPES[t].label;
    const p = plan || Object.values(S().plans).find(x => x.gid === gid);
    const same = (p?.rooms || []).filter(r => r.name === label || r.name.startsWith(label + ' ')).length;
    return same ? `${label} ${same + 1}` : label;
  }

  async function begin() {
    tapFx();
    if (wifiAvailable() && !(await requestLocationPermission())) { sfx('error'); toast('Izinin lokasi dulu biar Wi-Fi bisa dibaca', 'err'); return; }
    try { if (typeof DeviceMotionEvent?.requestPermission === 'function') await DeviceMotionEvent.requestPermission(); } catch { /* ignore */ }
    sfx('ptt_down'); buzz('medium');
    walk.current = startWalk({ onUpdate: setLive });
    setStep('wall1');
  }

  function corner() {
    sfx('confirm'); buzz('success');
    walk.current.corner();
    setStep('wall2');
  }

  function finish() {
    const r = walk.current.stop();
    walk.current = null;
    const [a = 0, b = 0] = r.segments;
    const w = Math.max(1, Math.round((a || 3) * 2) / 2), h = Math.max(1, Math.round((b || a || 3) * 2) / 2);
    setSize({ w, h });
    setSamples(r.samples);
    sfx('roger'); buzz('success');
    setStep('done');
  }

  async function save(again) {
    tapFx();
    const p = (initialPlanId && S().plans[initialPlanId]) || await ensurePlan(gid);
    const pos = placeRoom(p.rooms, size.w, size.h);
    const room = { id: randId(4), name: roomName(type), type, ...pos, w: size.w, h: size.h, samples };
    await savePlan({ ...p, rooms: [...p.rooms, room] });
    sfx('success'); buzz('success');
    toast(`${room.name} kedaftar`, 'ok');
    setCount(c => c + 1);
    if (again) { setType(null); setSamples([]); setLive({ segM: 0, samples: 0, aps: 0, segments: [] }); setStep('pick'); }
    else nav.pop();
  }

  const noWifi = !wifiAvailable();
  const T = type ? ROOM_TYPES[type] : null;

  return (
    <>
      <div className="header">
        <button className="icon-btn" onClick={() => { sfx('back'); nav.pop(); }}><ArrowLeft size={20} /></button>
        <div className="title"><h2>Daftarin ruangan</h2><div className="sub">{count ? `${count} ruangan baru kedaftar` : 'Gampang, tinggal jalan'}</div></div>
      </div>
      <div className="scroll" style={{ paddingBottom: 'calc(var(--bottom) + 20px)' }}>
        <div className="pad wiz">
          <AnimatePresence mode="wait">
            <motion.div key={step} initial={{ opacity: 0, x: 30 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -30 }} transition={{ duration: .2 }}>
              {step === 'pick' && (
                <>
                  <h1 className="wiz-title">Ruangan apa ini?</h1>
                  <p className="muted wiz-lead">Pilih ruangan yang mau kamu daftarin.</p>
                  <div className="room-tiles">
                    {Object.entries(ROOM_TYPES).map(([k, t]) => (
                      <Press key={k} className={`room-tile ${type === k ? 'on' : ''}`} style={{ '--c': t.color }} onClick={() => { setType(k); setTimeout(() => setStep('ready'), 160); }}>
                        <RoomIcon type={k} size={30} />
                        <span>{t.label}</span>
                      </Press>
                    ))}
                  </div>
                </>
              )}
              {step === 'ready' && T && (
                <>
                  <h1 className="wiz-title">Berdiri di pojok {T.label}</h1>
                  <WalkArt color={T.color} phase={0} />
                  <ol className="wiz-steps">
                    <li>Berdiri di salah satu <b>pojok ruangan</b>.</li>
                    <li>Pegang HP di depan dada, lalu tekan <b>Mulai</b>.</li>
                    <li>Jalan biasa nyusurin tembok sampai pojok berikutnya.</li>
                  </ol>
                  {noWifi && <div className="card wiz-note"><Smartphone size={18} /> Rekam Wi-Fi cuma jalan di aplikasi Android. Ukuran tetap bisa diisi.</div>}
                  <button className="btn primary block wiz-big" onClick={begin}><Play size={22} fill="currentColor" /> Mulai</button>
                  <button className="btn ghost block" onClick={() => { tapFx(); setStep('done'); }}>Lewati, isi ukuran sendiri</button>
                </>
              )}
              {(step === 'wall1' || step === 'wall2') && T && (
                <>
                  <h1 className="wiz-title">{step === 'wall1' ? 'Jalan sampai pojok berikutnya' : 'Belok, jalan lagi sampai pojok'}</h1>
                  <WalkArt color={T.color} phase={step === 'wall1' ? 1 : 2} walking />
                  <div className="walk-stats">
                    <div><Footprints size={20} /><b className="mono">{fmt(live.segM)} m</b><span>{step === 'wall1' ? 'tembok 1' : 'tembok 2'}</span></div>
                    <div><Wifi size={20} /><b className="mono">{live.aps}</b><span>Wi-Fi kebaca</span></div>
                  </div>
                  {step === 'wall2' && <p className="muted" style={{ textAlign: 'center', fontSize: 14 }}>Tembok 1: <b className="mono">{fmt(live.segments[0] || 0)} m</b></p>}
                  {step === 'wall1'
                    ? <button className="btn primary block wiz-big" onClick={corner}><CornerDownRight size={22} /> Sampai pojok</button>
                    : <button className="btn primary block wiz-big" onClick={finish}><Check size={22} /> Selesai</button>}
                  <button className="btn ghost block" onClick={() => { tapFx(); walk.current?.cancel(); walk.current = null; setStep('ready'); }}><RotateCcw size={16} /> Ulangi</button>
                </>
              )}
              {step === 'done' && T && (
                <>
                  <h1 className="wiz-title">{roomName(type)} siap!</h1>
                  <div className="card" style={{ padding: 16, display: 'flex', gap: 14, alignItems: 'center', marginBottom: 16 }}>
                    <div className="row-ico" style={{ width: 52, height: 52, borderRadius: 16, background: `color-mix(in srgb, ${T.color} 18%, transparent)` }}><RoomIcon type={type} size={26} /></div>
                    <div style={{ flex: 1 }}>
                      <b style={{ fontFamily: 'var(--display)', fontSize: 18 }}>{fmt(size.w)} × {fmt(size.h)} m</b>
                      <div className="muted" style={{ fontSize: 13 }}>{samples.length ? `${samples.length} rekaman sinyal Wi-Fi` : 'Belum ada rekaman Wi-Fi'}</div>
                    </div>
                  </div>
                  <p className="muted" style={{ fontSize: 13.5, marginBottom: 10 }}>Ukurannya kurang pas? Benerin di sini.</p>
                  <div style={{ display: 'flex', gap: 10, marginBottom: 18 }}>
                    <Stepper label="Panjang" value={size.w} onChange={w => setSize(s => ({ ...s, w }))} />
                    <Stepper label="Lebar" value={size.h} onChange={h => setSize(s => ({ ...s, h }))} />
                  </div>
                  <button className="btn primary block wiz-big" onClick={() => save(true)}><Plus size={22} /> Simpan & daftarin ruangan lain</button>
                  <button className="btn secondary block" style={{ marginTop: 10 }} onClick={() => save(false)}><Check size={18} /> Simpan & selesai</button>
                </>
              )}
            </motion.div>
          </AnimatePresence>
        </div>
      </div>
    </>
  );
}

function WalkArt({ color, phase, walking }) {
  // top-down room with a dotted path along two walls and a person marker
  return (
    <div className="walk-art">
      <svg width="240" height="150" viewBox="0 0 240 150">
        <rect x="24" y="24" width="192" height="104" rx="10" fill={color} fillOpacity=".14" stroke={color} strokeWidth="3" />
        <path d="M36 116 H204" stroke={phase >= 1 ? color : 'var(--line2)'} strokeWidth="4" strokeDasharray="2 9" strokeLinecap="round" />
        <path d="M204 116 V36" stroke={phase >= 2 ? color : 'var(--line2)'} strokeWidth="4" strokeDasharray="2 9" strokeLinecap="round" />
        <circle cx="36" cy="116" r="7" fill="var(--surface)" stroke={color} strokeWidth="3" />
        <circle cx="204" cy="116" r="7" fill="var(--surface)" stroke={color} strokeWidth="3" />
        <circle cx="204" cy="36" r="7" fill="var(--surface)" stroke={color} strokeWidth="3" />
        <g>
          {walking && <animateTransform attributeName="transform" type="translate" values={phase === 1 ? '0 0; 168 0' : '168 0; 168 -80'} dur="3s" repeatCount="indefinite" />}
          <circle cx="36" cy="116" r="14" fill={color} stroke="#fff" strokeWidth="3.5" />
          <path d="M31 116l4 4 7-8" stroke="#fff" strokeWidth="0" fill="none" />
        </g>
        <text x="120" y="144" textAnchor="middle" fontSize="11" fontWeight="700" fill="var(--muted)" fontFamily="var(--mono)">{phase === 2 ? 'tembok 2' : 'tembok 1'}</text>
      </svg>
    </div>
  );
}
