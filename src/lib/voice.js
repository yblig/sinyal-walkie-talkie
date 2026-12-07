// Voice recording (push-to-talk) and playback queue with radio squelch/roger beeps.
import { get as idbGet, set as idbSet, del as idbDel } from 'idb-keyval';
import { audio } from './audio.js';
import { sfx, sfxDuration } from './sfx.js';
import { S, set, patchMessage } from '../store.js';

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
  const c = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/webm', 'audio/mp4'];
  for (const m of c) { try { if (window.MediaRecorder?.isTypeSupported(m)) return m; } catch { /* ignore */ } }
  return '';
}

// Returns a controller: { stop(): Promise<{blob,dur,peaks,mime}|null>, cancel(), level() }
export async function startRecording({ onLevel, onAutoStop } = {}) {
  const s = await ensureMic();
  const mime = pickMime();
  const rec = new MediaRecorder(s, mime ? { mimeType: mime, audioBitsPerSecond: 24000 } : { audioBitsPerSecond: 24000 });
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
export const voiceStore = {
  put: (id, blob) => idbSet('v:' + id, blob),
  get: id => idbGet('v:' + id),
  del: id => idbDel('v:' + id)
};

// ---- playback queue
const el = new Audio();
el.preload = 'auto';
let queue = [];
let current = null;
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
  if (item.radio !== false) { sfx('squelch'); await wait(Math.max(120, sfxDuration('squelch') * 1000 - 120)); }
  if (current !== item) return;
  if (urlNow) URL.revokeObjectURL(urlNow);
  urlNow = URL.createObjectURL(blob);
  el.src = urlNow;
  el.currentTime = 0;
  try {
    await el.play();
    cancelAnimationFrame(raf); raf = requestAnimationFrame(tick);
    patchMessage(item.gid, item.id, { heard: true });
  } catch (e) {
    console.warn('play failed', e);
    finish(false);
  }
}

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
    if (current) { el.pause(); current = null; cancelAnimationFrame(raf); set({ playing: null, rx: null }); }
  },
  isBusy: () => !!current
};

export function fmtDur(s) {
  s = Math.max(0, Math.round(s));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
