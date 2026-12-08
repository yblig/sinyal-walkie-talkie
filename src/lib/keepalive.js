// Android foreground service: keeps the radio connected and location flowing in the background.
import { Capacitor, registerPlugin } from '@capacitor/core';
import { S } from '../store.js';

const KeepAlive = registerPlugin('KeepAlive');
const native = Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
export const keepAliveSupported = native;
let running = false;

export async function syncKeepAlive() {
  if (!native) return;
  const want = S().settings.background && Object.keys(S().groups).length > 0;
  window.__keepAudio = !!S().settings.background;
  try {
    if (want && !running) { await KeepAlive.start({ text: S().settings.shareLocation ? 'Radio nyala, lokasi dibagikan ke grup' : 'Radio nyala (lokasi disembunyikan)' }); running = true; }
    else if (!want && running) { await KeepAlive.stop(); running = false; }
  } catch (e) { console.warn('keepalive', e?.message); }
}
export async function syncVolumePtt() { if (native) try { await KeepAlive.setVolumePtt({ on: !!S().settings.volPtt }); } catch { /* ignore */ } }
export async function batteryExempt() {
  if (!native) return true;
  try { return (await KeepAlive.batteryStatus()).ignoring; } catch { return true; }
}
export async function requestBatteryExemption() { if (native) try { await KeepAlive.requestBatteryExemption(); } catch { /* ignore */ } }
