import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Mic, X, Volume2, Lock } from 'lucide-react';
import { useStore, set, S, toast } from '../store.js';
import { startRecording, ensureMic, micReady, player, fmtDur, MAX_SEC } from '../lib/voice.js';
import { sendVoice } from '../service.js';
import { sfx, buzz } from '../lib/sfx.js';

export default function PTT({ gid }) {
  const mode = useStore(s => s.settings.pttMode);
  const rx = useStore(s => s.rx);
  const [state, setState] = useState('idle'); // idle | arming | rec | cancel
  const [level, setLevel] = useState(0);
  const [t, setT] = useState(0);
  const ctl = useRef(null);
  const start = useRef(null);
  const released = useRef(false);
  const stateRef = useRef(state);
  stateRef.current = state;

  useEffect(() => () => { ctl.current?.cancel(); set({ tx: false }); }, []);
  // hardware volume-up key = push-to-talk (Android, opt-in)
  useEffect(() => {
    const on = e => {
      if (e.down) { if (stateRef.current === 'idle') begin(null); }
      else { released.current = true; if (stateRef.current === 'rec') finish(false); }
    };
    window.addEventListener('volptt', on);
    return () => window.removeEventListener('volptt', on);
  }, []);

  async function begin(e) {
    if (stateRef.current !== 'idle') return;
    released.current = false;
    start.current = e ? { x: e.clientX, y: e.clientY } : null;
    setState('arming');
    const hadMic = micReady();
    try { await ensureMic(); }
    catch { setState('idle'); sfx('error'); buzz('error'); toast('Izin mikrofon ditolak. Aktifin di Pengaturan HP.', 'err', 3500); return; }
    if (!hadMic && mode === 'hold' && released.current) { setState('idle'); toast('Mic siap! Tahan tombolnya lagi buat ngomong', 'ok'); return; }
    if (released.current && mode === 'hold') { setState('idle'); return; }
    player.stop();
    sfx('ptt_down'); buzz('medium');
    set({ tx: true });
    await new Promise(r => setTimeout(r, 140));
    if (released.current && mode === 'hold') { set({ tx: false }); setState('idle'); return; }
    try {
      ctl.current = await startRecording({ onLevel: (l, el) => { setLevel(l); setT(el); }, onAutoStop: () => finish(false) });
      setState('rec');
    } catch (err) {
      console.warn(err); set({ tx: false }); setState('idle'); sfx('error'); toast('Mic nggak bisa dipakai', 'err');
    }
  }

  async function finish(cancel) {
    const c = ctl.current;
    ctl.current = null;
    set({ tx: false });
    setLevel(0);
    if (!c) { setState('idle'); return; }
    if (cancel) { c.cancel(); setState('idle'); sfx('cancel'); buzz('light'); toast('Dibatalin'); return; }
    setState('idle');
    const r = await c.stop();
    setT(0);
    if (!r || r.dur < 0.6 || !r.blob.size) { sfx('error'); buzz('error'); toast('Kependekan. Tahan tombolnya sambil ngomong ya', 'info'); return; }
    sfx('roger'); buzz('light');
    const ok = await sendVoice(gid, r);
    if (!ok) toast('Belum kekirim, nanti dicoba lagi pas online', 'err');
  }

  // hold mode
  const onDown = e => {
    e.preventDefault();
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    if (mode === 'tap') return;
    begin(e);
  };
  const onMove = e => {
    if (mode === 'tap' || !start.current) return;
    if (stateRef.current !== 'rec' && stateRef.current !== 'cancel') return;
    const d = Math.hypot(e.clientX - start.current.x, e.clientY - start.current.y);
    const next = d > 120 ? 'cancel' : 'rec';
    if (next !== stateRef.current) { setState(next); buzz('tap'); }
  };
  const onUp = () => {
    if (mode === 'tap') {
      if (stateRef.current === 'idle') begin(null);
      else if (stateRef.current === 'rec') finish(false);
      return;
    }
    released.current = true;
    if (stateRef.current === 'rec') finish(false);
    else if (stateRef.current === 'cancel') finish(true);
  };

  const recording = state === 'rec' || state === 'cancel';
  const cls = state === 'cancel' ? 'cancel' : recording ? 'rec' : rx ? 'rx' : '';
  const hint = state === 'cancel' ? 'Lepas buat batalin'
    : recording ? (mode === 'tap' ? 'Ketuk lagi buat kirim' : 'Lepas buat kirim · geser jauh buat batal')
    : rx ? `${rx.name} lagi ngomong…`
    : mode === 'tap' ? 'Ketuk buat mulai ngomong' : 'Tahan tombol sambil ngomong';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
      <div className="ptt-wrap">
        {recording && [0, 1].map(i => (
          <motion.div key={i} className="ptt-ring" style={{ borderColor: state === 'cancel' ? 'var(--muted)' : 'var(--danger)' }}
            animate={{ scale: 1 + level * 0.32 + i * 0.1, opacity: 0.25 + level * 0.6 - i * 0.15 }} transition={{ duration: 0.08 }} />
        ))}
        {rx && !recording && <div style={{ position: 'absolute', inset: 10, color: 'var(--green)' }}><span className="pulse-ring" /><span className="pulse-ring" style={{ animationDelay: '1s' }} /></div>}
        <motion.button className={`ptt ${cls}`} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={() => { released.current = true; if (stateRef.current !== 'idle' && mode === 'hold') finish(true); }}
          onContextMenu={e => e.preventDefault()} whileTap={{ scale: 0.97 }} aria-label="Push to talk" data-ptt>
          <div className="core">
            {state === 'cancel' ? <X size={34} strokeWidth={2.6} /> : rx && !recording ? <Volume2 size={34} strokeWidth={2.4} /> : <Mic size={34} strokeWidth={2.4} />}
            <b>{state === 'cancel' ? 'BATAL' : recording ? fmtDur(t) : rx ? 'RX' : state === 'arming' ? '…' : 'PTT'}</b>
          </div>
        </motion.button>
      </div>
      <div className="ptt-hint">{hint}</div>
      {recording && (
        <div style={{ width: 180, height: 4, borderRadius: 2, background: 'var(--surface3)', overflow: 'hidden' }}>
          <div style={{ width: `${(t / MAX_SEC) * 100}%`, height: '100%', background: t > MAX_SEC - 10 ? 'var(--danger)' : 'var(--primary)' }} />
        </div>
      )}
      {mode === 'tap' && !recording && <div className="faint" style={{ fontSize: 11, display: 'flex', gap: 4, alignItems: 'center' }}><Lock size={11} /> Mode ketuk aktif</div>}
    </div>
  );
}
