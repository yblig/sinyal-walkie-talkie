import { audio } from './audio.js';
import { haptics } from './haptics.js';
import { S } from '../store.js';

const FILES = ['tap', 'confirm', 'back', 'toggle', 'whoosh', 'error', 'success', 'cancel',
  'ptt_down', 'roger', 'incoming', 'squelch', 'join', 'ping', 'sent'];
const RADIO = new Set(['ptt_down', 'roger', 'incoming', 'squelch', 'sent']);

export async function loadSfx() {
  const map = {};
  for (const f of FILES) map[f] = `audio/${f}.wav`;
  try { await audio.load(map); } catch (e) { console.warn('sfx load', e); }
}

export function sfx(name, opts) {
  const st = S().settings;
  if (RADIO.has(name) ? !st.beeps : !st.sfx) return;
  audio.play(name, opts);
}

export function buzz(kind = 'tap') {
  if (!S().settings.haptics) return;
  haptics[kind]?.();
}

export function tapFx() { sfx('tap'); buzz('tap'); }

// Wait for a short sfx (for squelch → voice → roger sequencing)
export function sfxDuration(name) { return audio.buffers?.get(name)?.duration || 0; }
