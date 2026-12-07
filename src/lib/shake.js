// "Shake the phone hard 3x" → SOS countdown (opt-in).
import { S, set } from '../store.js';
let hits = [], last = 0, on = false;
function onMotion(e) {
  const a = e.accelerationIncludingGravity;
  if (!a || a.x == null || !S().settings.shakeSos) return;
  const m = Math.sqrt(a.x * a.x + a.y * a.y + a.z * a.z);
  const now = Date.now();
  if (m > 27 && now - (hits[hits.length - 1] || 0) > 180) {
    hits = [...hits.filter(t => now - t < 1600), now];
    if (hits.length >= 3 && now - last > 30000 && !S().sosLocal) {
      last = now; hits = [];
      const gid = Object.keys(S().groups)[0];
      if (gid) set({ sosLocal: { gid, shake: true } });
    }
  }
}
export function initShake() { if (on) return; on = true; window.addEventListener('devicemotion', onMotion); }
