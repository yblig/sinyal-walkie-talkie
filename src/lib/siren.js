// Loud two-tone siren generated with Web Audio (no file needed).
import { audio } from './audio.js';
let nodes = null;
export function sirenStart(vol = 0.5) {
  const ctx = audio.ctx;
  if (!ctx || nodes) return;
  try { ctx.resume(); } catch { /* ignore */ }
  const o = ctx.createOscillator(); o.type = 'sawtooth';
  const lfo = ctx.createOscillator(); lfo.frequency.value = 1.6;
  const lfoGain = ctx.createGain(); lfoGain.gain.value = 380;
  lfo.connect(lfoGain); lfoGain.connect(o.frequency); o.frequency.value = 980;
  const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 2600;
  const g = ctx.createGain(); g.gain.value = vol;
  o.connect(f); f.connect(g); g.connect(ctx.destination);
  o.start(); lfo.start();
  nodes = { o, lfo, g };
}
export function sirenStop() {
  if (!nodes) return;
  try { nodes.g.gain.setTargetAtTime(0, audio.ctx.currentTime, 0.05); nodes.o.stop(audio.ctx.currentTime + 0.3); nodes.lfo.stop(audio.ctx.currentTime + 0.3); } catch { /* ignore */ }
  nodes = null;
}
