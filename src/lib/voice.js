// Voice recording (push-to-talk) and playback queue with radio squelch/roger beeps.
import { get as idbGet, set as idbSet, del as idbDel } from 'idb-keyval';
import { audio } from './audio.js';
import { sfx, sfxDuration } from './sfx.js';
import { S, set, patchMessage, toast } from '../store.js';

export const MAX_SEC = 60;
let stream = null;
let releaseTimer = null;

export async function ensureMic() {
  clearTimeout(releaseTimer);
  if (stream && stream.getTracks().some(t => t.readyState === 'live')) return stream;
  stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 }
  });
  return stream;
}
export function micReady() { return !!stream && stream.getTracks().some(t => t.readyState === 'live'); }
export function releaseMicSoon(ms = 20000) {
  clearTimeout(releaseTimer);
  releaseTimer = setTimeout(() => { stream?.getTracks().forEach(t => t.stop()); stream = null; }, ms);
}

function pickMime() {
  // AAC in MP4 plays on Android, iPhone and every browser; fall back to Opus/WebM.
  const c = ['audio/mp4;codecs=mp4a.40.2', 'audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus', 'audio/webm'];
  for (const m of c) { try { if (window.MediaRecorder?.isTypeSupported(m)) return m; } catch { /* ignore */ } }
  return '';
}

// Returns a controller: { stop(): Promise<{blob,dur,peaks,mime}|null>, cancel(), level() }
export async function startRecording({ onLevel, onAutoStop } = {}) {
  const s = await ensureMic();
  const mime = pickMime();
  const rec = new MediaRecorder(s, mime ? { mimeType: mime, audioBitsPerSecond: S().settings.dataSaver ? 12000 : 20000 } : { audioBitsPerSecond: S().settings.dataSaver ? 12000 : 20000 });
  const chunks = [];
  rec.ondataavailable = e => { if (e.data?.size) chunks.push(e.data); };
  const ctx = audio.ctx;
  if (ctx.state !== 'running') { try { await ctx.resume(); } catch { /* ignore */ } }
  const srcNode = ctx.createMediaStreamSource(s);
  const an = ctx.createAnalyser();
  an.fftSize = 512;
  srcNode.connect(an);
  const buf = new Float32Array(an.fftSize);
  const levels = [];
  let lvl = 0;
  const t0 = performance.now();
  const iv = setInterval(() => {
    an.getFloatTimeDomainData(buf);
    let sum = 0;
    for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
    const rms = Math.sqrt(sum / buf.length);
    lvl = Math.min(1, rms * 5.5);
    levels.push(lvl);
    onLevel?.(lvl, (performance.now() - t0) / 1000);
    if ((performance.now() - t0) / 1000 >= MAX_SEC) onAutoStop?.();
  }, 60);
  rec.start(250);
  let finished = false;
  const cleanup = () => { clearInterval(iv); try { srcNode.disconnect(); } catch { /* ignore */ } };

  return {
    level: () => lvl,
    elapsed: () => (performance.now() - t0) / 1000,
    cancel() {
      if (finished) return; finished = true; cleanup();
      try { rec.stop(); } catch { /* ignore */ }
    },
    stop() {
      if (finished) return Promise.resolve(null);
      finished = true;
      const dur = (performance.now() - t0) / 1000;
      return new Promise(resolve => {
        rec.onstop = () => {
          cleanup();
          const blob = new Blob(chunks, { type: rec.mimeType || mime || 'audio/webm' });
          resolve({ blob, dur: Math.min(dur, MAX_SEC), peaks: downsample(levels, 36), mime: blob.type });
        };
        try { rec.requestData(); } catch { /* ignore */ }
        try { rec.stop(); } catch { resolve(null); }
      });
    }
  };
}

function downsample(arr, n) {
  if (!arr.length) return new Array(n).fill(0.1);
  const out = [];
  for (let i = 0; i < n; i++) {
    const a = Math.floor((i / n) * arr.length), b = Math.max(a + 1, Math.floor(((i + 1) / n) * arr.length));
    let m = 0;
    for (let j = a; j < b && j < arr.length; j++) m = Math.max(m, arr[j]);
    out.push(Math.round(Math.max(0.06, Math.min(1, m)) * 100) / 100);
  }
  return out;
}

// ---- audio blob storage
// stored as ArrayBuffer (+type): Blobs in IndexedDB are flaky on some Safari versions
const memVoices = new Map();
export const voiceStore = {
  async put(id, blob) {
    memVoices.set(id, blob);
    try { await idbSet('v:' + id, { type: blob.type, buf: await blob.arrayBuffer() }); } catch (e) { console.warn('voice store', e?.message); }
  },
  async get(id) {
    if (memVoices.has(id)) return memVoices.get(id);
    try {
      const v = await idbGet('v:' + id);
      if (!v) return null;
      if (v instanceof Blob) return v;
      return new Blob([v.buf], { type: v.type });
    } catch { return null; }
  },
  del(id) { memVoices.delete(id); return idbDel('v:' + id).catch(() => {}); }
};

// ---- playback queue
const el = new Audio();
el.preload = 'auto';
el.setAttribute('playsinline', '');
// iOS only lets an <audio> element play programmatically after it played once inside a tap.
const SILENT = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=';
let unlocked = false;
const unlock = () => {
  if (unlocked) return;
  unlocked = true;
  if (current) return;
  try { el.src = SILENT; const p = el.play(); p?.then(() => el.pause()).catch(() => { unlocked = false; }); } catch { unlocked = false; }
};
['pointerdown', 'touchend'].forEach(e => window.addEventListener(e, unlock, { capture: true, passive: true }));
let queue = [];
let current = null;
let playedHook = null;
let announceHook = null;
export const setPlayHooks = (played, announce) => { playedHook = played; announceHook = announce; };
// optional walkie-talkie colouring of playback
let fxChain = null;
function ensureFx() {
  const ctx = audio.ctx;
  if (fxChain || !ctx) return fxChain;
  try {
    const src = ctx.createMediaElementSource(el);
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 320;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 3200;
    const sh = ctx.createWaveShaper(); const c = new Float32Array(256); for (let i = 0; i < 256; i++) { const x = i / 128 - 1; c[i] = Math.tanh(x * 2.2); } sh.curve = c;
    const dry = ctx.createGain(), wet = ctx.createGain();
    src.connect(dry); dry.connect(ctx.destination);
    src.connect(hp); hp.connect(lp); lp.connect(sh); sh.connect(wet); wet.connect(ctx.destination);
    fxChain = { dry, wet };
  } catch (e) { console.warn('fx', e?.message); }
  return fxChain;
}
function applyFx() {
  const on = S().settings.radioFx;
  if (!on && !fxChain) return;
  const f = ensureFx();
  if (!f) return;
  f.dry.gain.value = on ? 0 : 1; f.wet.gain.value = on ? 0.9 : 0;
  if (audio.ctx.state !== 'running') audio.ctx.resume().catch(() => {});
}
let urlNow = null;
let raf = 0;

function tick() {
  if (current && el.duration && isFinite(el.duration)) {
    set({ playing: { ...current, progress: el.currentTime / el.duration } });
  } else if (current && current.dur) {
    set({ playing: { ...current, progress: Math.min(1, el.currentTime / current.dur) } });
  }
  if (current) raf = requestAnimationFrame(tick);
}

const wait = ms => new Promise(r => setTimeout(r, ms));

async function playNext() {
  if (current || !queue.length) return;
  const item = queue.shift();
  const blob = await voiceStore.get(item.id);
  if (!blob) { playNext(); return; }
  current = item;
  set({ playing: { ...item, progress: 0 }, rx: { gid: item.gid, uid: item.from, name: item.name, color: item.color } });
  if (item.radio !== false && announceHook && S().settings.announce) { try { await announceHook(item); } catch { /* ignore */ } }
  if (item.radio !== false) { sfx('squelch'); await wait(Math.max(120, sfxDuration('squelch') * 1000 - 120)); }
  if (current !== item) return;
  const base = (blob.type || '').split(';')[0];
  const native = !base || el.canPlayType(base) !== '';
  if (native) {
    if (urlNow) URL.revokeObjectURL(urlNow);
    urlNow = URL.createObjectURL(blob);
    el.src = urlNow;
    el.currentTime = 0;
    const fxm = (S().messages[item.gid] || []).find(x => x.id === item.id)?.fx;
    const fxRate = fxm === 'chipmunk' ? 1.5 : fxm === 'giant' ? 0.7 : 1;
    el.preservesPitch = !fxm; el.webkitPreservesPitch = !fxm;
    el.playbackRate = (S().settings.speed || 1) * fxRate;
    applyFx();
    try {
      await el.play();
      playedHook?.(item);
      cancelAnimationFrame(raf); raf = requestAnimationFrame(tick);
      patchMessage(item.gid, item.id, { heard: true });
      return;
    } catch (e) { console.warn('play failed, trying Web Audio', e?.message); }
  }
  // fallback: decode with Web Audio (handles formats the <audio> element refuses)
  try {
    const ctx = audio.ctx;
    if (ctx.state !== 'running') await ctx.resume();
    const buf = await ctx.decodeAudioData(await blob.arrayBuffer());
    if (current !== item) return;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = S().settings.speed || 1;
    src.connect(ctx.destination);
    playedHook?.(item);
    const t0 = ctx.currentTime;
    webSrc = src;
    src.onended = () => { if (webSrc === src) { webSrc = null; finish(true); } };
    src.start();
    patchMessage(item.gid, item.id, { heard: true });
    const loop = () => { if (webSrc !== src) return; set({ playing: { ...item, progress: Math.min(1, (ctx.currentTime - t0) / buf.duration) } }); raf = requestAnimationFrame(loop); };
    cancelAnimationFrame(raf); raf = requestAnimationFrame(loop);
  } catch (e) {
    console.warn('decode failed', e?.message);
    toast('Pesan suara ini nggak bisa diputar di perangkat ini', 'err');
    finish(false);
  }
}
let webSrc = null;

function finish(withRoger = true) {
  const was = current;
  current = null;
  cancelAnimationFrame(raf);
  set({ playing: null, rx: null });
  if (was && withRoger && was.radio !== false) sfx('roger');
  setTimeout(playNext, withRoger ? 380 : 50);
}

el.addEventListener('ended', () => finish(true));
el.addEventListener('error', () => { if (current) finish(false); });

export const player = {
  play(item) {       // user tapped: interrupt and play now
    if (current?.id === item.id) { this.stop(); return; }
    queue = queue.filter(q => q.id !== item.id);
    this.stop(false);
    queue.unshift({ ...item, radio: false });
    playNext();
  },
  enqueue(item) {
    if (current?.id === item.id || queue.some(q => q.id === item.id)) return;
    queue.push(item);
    playNext();
  },
  stop(clearQueue = true) {
    if (clearQueue) queue = [];
    if (webSrc) { const w = webSrc; webSrc = null; try { w.stop(); } catch { /* ignore */ } }
    if (current) { el.pause(); current = null; cancelAnimationFrame(raf); set({ playing: null, rx: null }); }
  },
  isBusy: () => !!current,
  queueUnheard(items) { items.forEach(i => this.enqueue(i)); },
  setSpeed(v) { el.playbackRate = v; if (webSrc) webSrc.playbackRate.value = v; }
};

export function fmtDur(s) {
  s = Math.max(0, Math.round(s));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
