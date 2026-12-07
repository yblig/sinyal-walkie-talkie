import React, { useState } from 'react';
import { Copy, Share2, Upload, ShieldAlert } from 'lucide-react';
import { S, set, toast } from '../store.js';
import { b64u, json } from '../lib/crypto.js';
import { copyText, shareText, readClipboard } from '../lib/device.js';
import { sfx } from '../lib/sfx.js';
import { confirmDialog } from './ui.jsx';

const PREFIX = 'SINYAL-BACKUP:';
export function makeBackup() {
  const st = S();
  const groups = Object.fromEntries(Object.entries(st.groups).map(([gid, g]) => [gid, { gid, key: g.key, name: g.name, color: g.color, createdBy: g.createdBy, createdAt: g.createdAt, places: g.places, meet: g.meet, pinned: g.pinned, muted: g.muted }]));
  const data = { v: 1, ts: Date.now(), profile: st.profile, identity: st.identity, groups, settings: st.settings };
  return PREFIX + b64u.enc(json.enc(data));
}
export function readBackup(text) {
  const i = String(text || '').indexOf(PREFIX);
  if (i < 0) return null;
  const raw = text.slice(i + PREFIX.length).trim().split(/\s/)[0];
  try { const d = json.dec(b64u.dec(raw)); return d?.v === 1 && d.profile && d.identity ? d : null; } catch { return null; }
}

export function BackupSheet({ close }) {
  const [code] = useState(makeBackup);
  const [paste, setPaste] = useState('');
  async function restore() {
    const d = readBackup(paste);
    if (!d) { sfx('error'); toast('Kode cadangan nggak valid', 'err'); return; }
    if (!(await confirmDialog({ title: 'Pulihkan dari cadangan?', text: `Profil "${d.profile.name}" dan ${Object.keys(d.groups).length} grup bakal dipasang di HP ini. Data sekarang diganti.`, ok: 'Pulihkan' }))) return;
    set({ profile: d.profile, identity: d.identity, groups: Object.fromEntries(Object.entries(d.groups).map(([k, g]) => [k, { ...g, joinedAt: Date.now(), unread: 0, lastTs: Date.now() }])), settings: { ...S().settings, ...d.settings }, onboarded: true });
    sfx('success'); toast('Berhasil dipulihkan, memuat ulang…', 'ok');
    setTimeout(() => location.reload(), 1200);
  }
  return (
    <>
      <h3>Kode cadangan</h3>
      <p className="muted" style={{ fontSize: 13.5, marginBottom: 12 }}>Pindah HP? Simpan kode ini, terus tempel di HP baru. Profil dan semua grup kamu ikut pindah.</p>
      <div className="sheet-body">
        <div className="card" style={{ padding: 12, display: 'flex', gap: 10, alignItems: 'center', marginBottom: 10, fontSize: 13, color: 'var(--yellow)', borderColor: 'color-mix(in srgb, var(--yellow) 40%, transparent)' }}><ShieldAlert size={18} /> Kode ini = kunci akun kamu. Jangan dikirim ke orang lain.</div>
        <div className="code-box" style={{ maxHeight: 90, overflow: 'hidden', fontSize: 11 }}>{code.slice(0, 220)}…</div>
        <div style={{ display: 'flex', gap: 10, marginTop: 10 }}>
          <button className="btn secondary" style={{ flex: 1 }} onClick={async () => { await copyText(code); sfx('success'); toast('Kode cadangan disalin', 'ok'); }}><Copy size={17} /> Salin</button>
          <button className="btn secondary" style={{ flex: 1 }} onClick={() => shareText(code, 'Cadangan Sinyal')}><Share2 size={17} /> Simpan ke…</button>
        </div>
        <div className="section-title">Pulihkan di HP ini</div>
        <textarea className="input mono" rows={3} style={{ height: 'auto', padding: 12, fontSize: 12, resize: 'none' }} placeholder="SINYAL-BACKUP:…" value={paste} onChange={e => setPaste(e.target.value)} />
        <div style={{ display: 'flex', gap: 10, marginTop: 10 }}>
          <button className="btn secondary" onClick={async () => setPaste(await readClipboard())}>Tempel</button>
          <button className="btn primary" style={{ flex: 1 }} disabled={!paste.trim()} onClick={restore}><Upload size={17} /> Pulihkan</button>
        </div>
        <div style={{ height: 10 }} />
      </div>
    </>
  );
}
