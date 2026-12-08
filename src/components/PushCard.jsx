import React, { useState } from 'react';
import { BellRing, X } from 'lucide-react';
import { useStore, S, set, toast } from '../store.js';
import { pushSupported, pushPermission, enablePush } from '../lib/push.js';
import { isIOS, isStandalone } from '../lib/device.js';
import { createProfile } from '../service.js';
import { storage } from '../lib/storage.js';
import { sfx } from '../lib/sfx.js';

export async function turnOnPush() {
  try {
    const sub = await enablePush();
    const p = S().profile;
    set({ profile: { ...p, push: sub } });
    await createProfile({ name: p.name, phone: p.phone, color: p.color, status: p.status });
    sfx('success'); toast('Notifikasi aktif. HP tetap bunyi pas app ditutup', 'ok', 3500);
    return true;
  } catch (e) {
    sfx('error');
    toast(e.message === 'DENIED' ? 'Izin notifikasi ditolak. Buka Pengaturan → Notifikasi → Sinyal' : e.message === 'UNSUPPORTED' ? (isIOS() && !isStandalone() ? 'Di iPhone: Tambah ke Layar Utama dulu, terus buka dari situ' : 'Browser ini belum dukung notifikasi') : 'Gagal nyalain notifikasi', 'err', 4500);
    return false;
  }
}

// Nudge on the Kanal tab when push isn't on yet (web only)
export default function PushCard() {
  const has = useStore(s => !!s.profile?.push);
  const [hide, setHide] = useState(() => storage.get('hidePushCard', false));
  if (has || hide || !pushSupported() || pushPermission() === 'denied') return null;
  return (
    <div className="card" style={{ padding: 14, display: 'flex', gap: 12, alignItems: 'center', borderColor: 'color-mix(in srgb, var(--primary) 45%, transparent)' }}>
      <BellRing size={22} color="var(--primary)" style={{ flexShrink: 0 }} />
      <div style={{ flex: 1, fontSize: 13.5, lineHeight: 1.4 }}><b>Biar tetap bunyi pas app ditutup</b><br /><span className="muted">Nyalain notifikasi buat pesan suara & SOS.</span></div>
      <button className="btn primary sm" onClick={turnOnPush}>Nyalain</button>
      <button className="icon-btn ghost" style={{ width: 32, height: 32 }} onClick={() => { storage.set('hidePushCard', true); setHide(true); }}><X size={15} /></button>
    </div>
  );
}
