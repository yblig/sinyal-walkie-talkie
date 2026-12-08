// Synthesised game sounds (no files, work fully offline).
import { audio } from '../lib/audio.js';
const ctx = () => { const c = audio.ctx; if (c && c.state !== 'running') c.resume().catch(() => {}); return c; };
function tone(f, t0, dur, { type = 'sine', vol = 0.5, f2 = null } = {}) {
  const c = ctx(); if (!c) return;
  const o = c.createOscillator(), g = c.createGain();
  o.type = type; o.frequency.setValueAtTime(f, c.currentTime + t0);
  if (f2) o.frequency.exponentialRampToValueAtTime(f2, c.currentTime + t0 + dur);
  g.gain.setValueAtTime(0.0001, c.currentTime + t0);
  g.gain.exponentialRampToValueAtTime(vol, c.currentTime + t0 + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + t0 + dur);
  o.connect(g); g.connect(c.destination); o.start(c.currentTime + t0); o.stop(c.currentTime + t0 + dur + 0.05);
}
function noise(t0, dur, vol = 0.8, lp = 900) {
  const c = ctx(); if (!c) return;
  const b = c.createBuffer(1, c.sampleRate * dur, c.sampleRate);
  const d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 2);
  const s = c.createBufferSource(); s.buffer = b;
  const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = lp;
  const g = c.createGain(); g.gain.value = vol;
  s.connect(f); f.connect(g); g.connect(c.destination); s.start(c.currentTime + t0);
}
export const synth = {
  // cricket: fast pulses around 4.5 kHz
  chirp(vol = 0.8) { for (let k = 0; k < 3; k++) for (let i = 0; i < 4; i++) tone(4400 + Math.random() * 300, k * 0.32 + i * 0.045, 0.03, { type: 'square', vol: vol * 0.5 }); },
  whistle(vol = 0.8) { tone(1800, 0, 0.25, { vol, f2: 2600 }); tone(2600, 0.3, 0.35, { vol, f2: 1500 }); },
  tick(fast = false) { tone(fast ? 1400 : 1000, 0, 0.04, { type: 'square', vol: 0.25 }); },
  boom() { noise(0, 1.4, 1.2, 600); tone(120, 0, 0.8, { type: 'sawtooth', vol: 0.6, f2: 30 }); },
  correct() { tone(660, 0, 0.12, { vol: 0.4 }); tone(990, 0.1, 0.2, { vol: 0.4 }); },
  pass() { tone(330, 0, 0.15, { type: 'triangle', vol: 0.4, f2: 220 }); },
  fanfare() { [523, 659, 784, 1046].forEach((f, i) => tone(f, i * 0.12, 0.3, { type: 'triangle', vol: 0.4 })); },
  reveal() { tone(220, 0, 0.5, { type: 'sawtooth', vol: 0.3, f2: 880 }); }
};
// keep the screen on during offline games (web + Android WebView support the Wake Lock API)
let lock = null;
export async function keepAwake(on) {
  try {
    if (on && 'wakeLock' in navigator) { lock = await navigator.wakeLock.request('screen'); }
    else if (!on && lock) { await lock.release(); lock = null; }
  } catch { /* ignore */ }
}
