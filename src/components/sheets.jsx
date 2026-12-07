import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { motion } from 'framer-motion';
import { Check, ClipboardPaste, Copy, Share2, UserPlus, Loader2, Navigation, MapPin, BatteryMedium, Clock, DoorOpen, Send, Radio, Users } from 'lucide-react';
import { useStore, S, COLORS, toast, isOnline, EMPTY, EMPTY_A, useShallow2 } from '../store.js';
import { Avatar, Press, openSheet } from './ui.jsx';
import { sfx, buzz, tapFx } from '../lib/sfx.js';
import { inviteCode, parseInviteCode } from '../lib/crypto.js';
import { createGroup, joinWithKey, sendInvite, channelNumber, frequency, createProfile } from '../service.js';
import { openSms, copyText, shareText, readClipboard, APP_URL, WEB_URL, joinLink, nameFromLink, phoneFromLocal, phoneToLocal, prettyPhone, openExternal } from '../lib/device.js';
import { distM, fmtDist, timeAgo, mapsLink, fmtCoord } from '../lib/location.js';
import { nav } from '../nav.js';

function ColorPick({ value, onChange }) {
  return (
    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
      {COLORS.map(c => (
        <Press key={c} onClick={() => onChange(c)} style={{ width: 34, height: 34, borderRadius: 17, background: c, display: 'grid', placeItems: 'center', boxShadow: value === c ? `0 0 0 3px var(--surface), 0 0 0 5px ${c}` : 'none' }}>
          {value === c && <Check size={17} color="#fff" strokeWidth={3} />}
        </Press>
      ))}
    </div>
  );
}

export function CreateGroupSheet({ close }) {
  const [name, setName] = useState('');
  const [color, setColor] = useState(COLORS[Math.floor(Math.random() * COLORS.length)]);
  const [busy, setBusy] = useState(false);
  async function go() {
    if (name.trim().length < 2) { sfx('error'); buzz('error'); return; }
    setBusy(true);
    const gid = await createGroup(name, color);
    sfx('success'); buzz('success');
    close();
    nav.push('channel', { gid });
    setTimeout(() => openInvite(gid), 450);
  }
  return (
    <>
      <h3>Bikin grup baru</h3>
      <p className="muted" style={{ fontSize: 14, marginBottom: 16 }}>Grup = channel radio kamu. Cuma anggota yang bisa denger suara dan lihat lokasi.</p>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div className="field"><label>Nama grup</label>
          <input className="input" autoFocus maxLength={28} placeholder="contoh: Tim Futsal, Keluarga" value={name} onChange={e => setName(e.target.value)} onKeyDown={e => e.key === 'Enter' && go()} />
        </div>
        <div className="field"><label>Warna</label><ColorPick value={color} onChange={setColor} /></div>
        <button className="btn primary block" disabled={busy || name.trim().length < 2} onClick={go}>
          {busy ? <Loader2 className="spin" size={18} /> : <Radio size={18} />} Buat grup
        </button>
      </div>
    </>
  );
}

export function JoinGroupSheet({ close, initial = '', auto = false }) {
  const [code, setCode] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => { if (auto && initial) setTimeout(go, 250); }, []);
  useEffect(() => { if (!initial) readClipboard().then(t => { if (parseInviteCode(t)) setCode(t.trim()); }); }, []);
  async function go() {
    const key = parseInviteCode(code);
    if (!key) { setErr('Kodenya nggak valid. Formatnya SNY-xxxx…'); sfx('error'); buzz('error'); return; }
    setBusy(true); setErr('');
    try {
      const r = await joinWithKey(key, { name: nameFromLink(code) || undefined });
      sfx('success'); buzz('success');
      toast(r.already ? 'Kamu udah ada di grup ini' : r.waiting && !nameFromLink(code) ? 'Udah gabung! Nama grup muncul pas anggota lain online' : `Gabung ke ${S().groups[r.gid].name}`, 'ok', 3200);
      close();
      nav.push('channel', { gid: r.gid });
    } catch (e) {
      setErr('Gagal gabung. Cek internet kamu terus coba lagi.');
      sfx('error'); buzz('error');
    } finally { setBusy(false); }
  }
  return (
    <>
      <h3>Gabung pakai kode</h3>
      <p className="muted" style={{ fontSize: 14, marginBottom: 16 }}>Minta kode undangan ke teman yang bikin grup, lalu tempel di sini.</p>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <textarea className="input mono" rows={3} style={{ height: 'auto', padding: 12, fontSize: 14, resize: 'none' }} placeholder="SNY-…" value={code} onChange={e => { setCode(e.target.value); setErr(''); }} />
        {err && <div className="err">{err}</div>}
        <div style={{ display: 'flex', gap: 10 }}>
          <button className="btn secondary" onClick={async () => { tapFx(); const t = await readClipboard(); if (t) setCode(t.trim()); }}><ClipboardPaste size={18} /> Tempel</button>
          <button className="btn primary" style={{ flex: 1 }} disabled={busy || !code.trim()} onClick={go}>{busy ? <><Loader2 className="spin" size={18} /> Nyari grup…</> : 'Gabung'}</button>
        </div>
      </div>
    </>
  );
}

export function openInvite(gid) { openSheet(InviteSheet, { gid }); }

export function InviteSheet({ gid, close }) {
  const g = useStore(s => s.groups[gid]);
  const conn = useStore(s => s.conn);
  const found = useStore(s => s.contacts.found);
  const members = useStore(s => s.members[gid] || EMPTY);
  const [qr, setQr] = useState('');
  const [sent, setSent] = useState({});
  const code = g ? inviteCode(g.key) : '';
  useEffect(() => { if (code) QRCode.toDataURL(joinLink(code, g.name), { margin: 1, width: 360, color: { dark: '#0c100e', light: '#ffffff' } }).then(setQr); }, [code]);
  if (!g) return null;
  const link = joinLink(code, g.name);
  const text = `Gabung grup "${g.name}" di Sinyal (walkie-talkie)\n\nTap link ini (iPhone/HP/laptop):\n${link}\n\nAtau di aplikasi Android: Gabung pakai kode → tempel\n${code}\n\nAPK Android: ${APP_URL}`;
  const candidates = Object.values(found).filter(f => !members[f.uid]);
  async function invite(f) {
    tapFx();
    setSent(s => ({ ...s, [f.uid]: 'busy' }));
    const ok = await sendInvite(f, gid);
    setSent(s => ({ ...s, [f.uid]: ok ? 'ok' : undefined }));
    if (ok) { sfx('sent'); toast(`Undangan dikirim ke ${f.name}`, 'ok'); } else { sfx('error'); toast('Gagal kirim, cek koneksi', 'err'); }
  }
  return (
    <>
      <h3>Undang ke {g.name}</h3>
      <p className="muted" style={{ fontSize: 13.5, marginBottom: 10 }}>Siapa pun yang punya kode ini bisa gabung. Bagikan cuma ke orang yang kamu percaya.</p>
      {conn !== 'online' && <div className="card" style={{ padding: '10px 12px', marginBottom: 12, display: 'flex', gap: 8, alignItems: 'center', fontSize: 13, borderColor: 'color-mix(in srgb, var(--yellow) 50%, transparent)' }}><Loader2 size={16} className="spin" color="var(--yellow)" /> Lagi nyambung ke server… tetap buka app ini sampai tersambung.</div>}
      <div className="sheet-body">
        <div style={{ display: 'flex', gap: 14, alignItems: 'center' }}>
          <div style={{ background: '#fff', borderRadius: 16, padding: 8, width: 132, height: 132, flexShrink: 0 }}>{qr && <img src={qr} width="116" height="116" alt="QR" />}</div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="code-box" style={{ fontSize: 11.5 }}>{code}</div>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 10, marginTop: 12 }}>
          <button className="btn secondary" style={{ flex: 1 }} onClick={async () => { tapFx(); await copyText(link); sfx('success'); toast('Link undangan disalin', 'ok'); }}><Copy size={17} /> Salin link</button>
          <button className="btn primary" style={{ flex: 1 }} onClick={async () => { tapFx(); const r = await shareText(text, 'Undangan Sinyal'); if (r === 'copied') toast('Teks undangan disalin', 'ok'); }}><Share2 size={17} /> Bagikan</button>
        </div>
        <div className="section-title"><UserPlus size={14} /> Dari kontak yang pakai Sinyal</div>
        {candidates.length ? (
          <div className="list">
            {candidates.map(f => (
              <div className="row" key={f.uid}>
                <Avatar name={f.name} color={f.color} size={40} />
                <div className="grow"><div className="t1">{f.contactName || f.name}</div><div className="t2">{f.name} · {prettyPhone(f.phone)}</div></div>
                {sent[f.uid] === 'ok' ? <span style={{ color: 'var(--green)', fontWeight: 650, fontSize: 13, display: 'flex', gap: 4 }}><Check size={16} /> Terkirim</span>
                  : <button className="btn secondary sm" disabled={sent[f.uid] === 'busy'} onClick={() => invite(f)}>{sent[f.uid] === 'busy' ? <Loader2 size={16} className="spin" /> : <Send size={15} />} Ajak</button>}
              </div>
            ))}
          </div>
        ) : (
          <div className="card" style={{ padding: 14, display: 'flex', gap: 12, alignItems: 'center' }}>
            <Users size={20} className="muted" />
            <div style={{ flex: 1, fontSize: 13.5 }} className="muted">Belum ada kontak yang ketemu. Buka tab Kontak buat sinkron.</div>
            <button className="btn ghost sm" onClick={() => { tapFx(); close(); nav.tab('kontak'); }}>Buka</button>
          </div>
        )}
        <div style={{ height: 10 }} />
      </div>
    </>
  );
}

export function PickGroupSheet({ entry, close }) {
  const groups = useShallow2(s => Object.values(s.groups));
  const members = useStore(s => s.members);
  const [sent, setSent] = useState({});
  return (
    <>
      <h3>Ajak {entry.contactName || entry.name}</h3>
      <p className="muted" style={{ fontSize: 13.5, marginBottom: 14 }}>Pilih grup. Undangannya terenkripsi khusus buat dia.</p>
      <div className="sheet-body">
        {groups.length ? <div className="list">
          {groups.map(g => {
            const already = !!members[g.gid]?.[entry.uid];
            return (
              <div className="row" key={g.gid}>
                <div className="row-ico" style={{ background: g.color, color: '#fff', fontFamily: 'var(--display)', fontWeight: 700 }}>{String(channelNumber(g.gid)).padStart(2, '0')}</div>
                <div className="grow"><div className="t1">{g.name}</div><div className="t2">{Object.keys(members[g.gid] || {}).length} anggota</div></div>
                {already ? <span className="muted" style={{ fontSize: 13 }}>Udah anggota</span>
                  : sent[g.gid] ? <span style={{ color: 'var(--green)', fontWeight: 650, fontSize: 13, display: 'flex', gap: 4 }}><Check size={16} /> Terkirim</span>
                  : <button className="btn secondary sm" onClick={async () => { tapFx(); const ok = await sendInvite(entry, g.gid); if (ok) { sfx('sent'); setSent(s => ({ ...s, [g.gid]: true })); } else { sfx('error'); toast('Gagal kirim', 'err'); } }}><Send size={15} /> Ajak</button>}
              </div>
            );
          })}
        </div> : <p className="muted">Kamu belum punya grup. Bikin dulu di tab Kanal.</p>}
        <div style={{ height: 10 }} />
      </div>
    </>
  );
}

export function MemberSheet({ gid, uid, close }) {
  const card = useStore(s => s.members[gid]?.[uid]);
  const myLoc = useStore(s => s.myLoc);
  useStore(s => s.pres[uid]);
  const meUid = S().profile.uid;
  if (!card) return null;
  const online = isOnline(uid, card);
  const d = card.loc && myLoc && uid !== meUid ? distM(myLoc, card.loc) : null;
  return (
    <>
      <div style={{ display: 'flex', gap: 14, alignItems: 'center', marginBottom: 16 }}>
        <Avatar name={card.name} color={card.color} size={62} online={online} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <h3 style={{ marginBottom: 2 }}>{card.name}{uid === meUid ? ' (kamu)' : ''}</h3>
          <div className="muted" style={{ fontSize: 13.5 }}>{online ? 'Online sekarang' : `Terakhir aktif ${timeAgo(card.ts)}`}</div>
        </div>
      </div>
      <div className="stat-grid" style={{ marginBottom: 14 }}>
        <div className="stat"><b>{d != null ? fmtDist(d) : '–'}</b><span>Jarak</span></div>
        <div className="stat"><b>{card.loc ? `±${Math.round(card.loc.acc)} m` : '–'}</b><span>Akurasi</span></div>
        <div className="stat"><b>{card.bat ? `${card.bat.level}%` : '–'}</b><span>{card.bat?.charging ? 'Ngecas' : 'Baterai'}</span></div>
      </div>
      <div className="list">
        <div className="row"><div className="row-ico" style={{ background: 'var(--primary-soft)', color: 'var(--primary)' }}><DoorOpen size={18} /></div>
          <div className="grow"><div className="t1">{card.room ? card.room.name : 'Ruangan nggak diketahui'}</div>
            <div className="t2">{card.room ? (card.room.manual ? 'Diatur manual' : `Deteksi Wi-Fi · yakin ${Math.round((card.room.conf || 0) * 100)}%`) : 'Belum ada denah / sinyal ruangan'}</div></div></div>
        <div className="row"><div className="row-ico" style={{ background: 'var(--green-soft)', color: 'var(--green)' }}><MapPin size={18} /></div>
          <div className="grow"><div className="t1">{card.loc ? `${card.loc.lat.toFixed(5)}, ${card.loc.lng.toFixed(5)}` : card.share === false ? 'Lokasi disembunyikan' : 'Belum ada lokasi'}</div>
            <div className="t2"><Clock size={12} />{card.loc ? `Diperbarui ${timeAgo(card.loc.ts)}` : '—'}</div></div></div>
      </div>
      {card.loc && uid !== meUid && (
        <button className="btn primary block" style={{ marginTop: 16 }} onClick={() => { tapFx(); openExternal(mapsLink(card.loc.lat, card.loc.lng)); }}><Navigation size={18} /> Arahkan ke {card.name}</button>
      )}
    </>
  );
}

export function EditProfileSheet({ close }) {
  const p = S().profile;
  const [name, setName] = useState(p.name);
  const [phone, setPhone] = useState(phoneToLocal(p.phone));
  const [color, setColor] = useState(p.color);
  const [err, setErr] = useState('');
  async function save() {
    if (name.trim().length < 2) { setErr('Nama minimal 2 huruf'); sfx('error'); return; }
    const n = phone.trim() ? phoneFromLocal(phone) : '';
    if (phone.trim() && !n) { setErr('Nomor HP belum bener'); sfx('error'); return; }
    await createProfile({ name, phone: n, color });
    sfx('success'); buzz('success'); toast('Profil disimpan', 'ok'); close();
  }
  return (
    <>
      <h3>Edit profil</h3>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 12 }}>
        <div style={{ display: 'grid', placeItems: 'center' }}><Avatar name={name || '?'} color={color} size={72} /></div>
        <div className="field"><label>Nama</label><input className="input" value={name} maxLength={24} onChange={e => { setName(e.target.value); setErr(''); }} /></div>
        <div className="field"><label>Nomor HP</label><div className="input-wrap"><span className="prefix">+{S().settings.countryCode}</span><input inputMode="tel" value={phone} onChange={e => { setPhone(e.target.value); setErr(''); }} /></div></div>
        <div className="field"><label>Warna</label><ColorPick value={color} onChange={setColor} /></div>
        {err && <div className="err">{err}</div>}
        <button className="btn primary block" onClick={save}>Simpan</button>
      </div>
    </>
  );
}

export function LcdBadge({ gid, color, size = 66 }) {
  const n = String(channelNumber(gid)).padStart(2, '0');
  return (
    <div className="lcd" style={{ width: size, height: size, background: `linear-gradient(160deg, color-mix(in srgb, ${color} 85%, #fff), ${color} 60%, color-mix(in srgb, ${color} 70%, #000))`, color: '#10140f' }}>
      <span className="ch">CH</span><span className="num" style={{ fontSize: size * 0.41 }}>{n}</span>
    </div>
  );
}
export { frequency };
export const Motion = motion;

// Send my position by SMS: works with weak signal and no internet.
export function SmsLocationSheet({ gid, sos = false, close }) {
  const myLoc = useStore(s => s.myLoc);
  const members = useStore(s => s.members);
  const groups = useStore(s => s.groups);
  const meUid = S().profile.uid;
  const people = [];
  const seen = new Set();
  for (const [g, ms] of Object.entries(members)) {
    if (!groups[g] || (gid && g !== gid)) continue;
    for (const m of Object.values(ms)) if (m.uid !== meUid && m.phone && !seen.has(m.uid)) { seen.add(m.uid); people.push(m); }
  }
  const [picked, setPicked] = useState(() => new Set(people.map(p => p.uid)));
  const toggle = uid => { tapFx(); setPicked(s => { const n = new Set(s); n.has(uid) ? n.delete(uid) : n.add(uid); return n; }); };
  const name = S().profile.name;
  const fresh = myLoc && Date.now() - myLoc.ts < 5 * 60000;
  function send() {
    if (!myLoc) return;
    const t = new Date(myLoc.ts).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
    const body = `${sos ? 'SOS! ' : ''}Lokasi ${name} (jam ${t}, akurasi ±${Math.round(myLoc.acc)} m):\n${fmtCoord(myLoc.lat, myLoc.lng)}\nhttps://maps.google.com/?q=${myLoc.lat.toFixed(6)},${myLoc.lng.toFixed(6)}${sos ? '\nTolong, aku butuh bantuan.' : ''}\n- dikirim dari Sinyal`;
    sfx(sos ? 'ping' : 'confirm'); buzz(sos ? 'heavy' : 'success');
    openSms(people.filter(p => picked.has(p.uid)).map(p => p.phone), body);
    close();
  }
  return (
    <>
      <h3>{sos ? 'SOS lewat SMS' : 'Kirim lokasi lewat SMS'}</h3>
      <p className="muted" style={{ fontSize: 13.5, marginBottom: 12 }}>Nggak butuh internet. Cukup ada sinyal HP walau cuma 1 bar. Biaya SMS biasa dari operator.</p>
      <div className="sheet-body">
        <div className="card" style={{ padding: 14, marginBottom: 12, background: sos ? 'var(--danger-soft)' : 'var(--surface2)', borderColor: sos ? 'color-mix(in srgb, var(--danger) 40%, transparent)' : undefined }}>
          {myLoc ? (
            <>
              <div className="muted" style={{ fontSize: 11.5, fontWeight: 700 }}>LOKASI KAMU {fresh ? '' : '(TERAKHIR)'}</div>
              <div className="mono" style={{ fontSize: 19, fontWeight: 700, margin: '4px 0' }}>{fmtCoord(myLoc.lat, myLoc.lng)}</div>
              <div className="muted" style={{ fontSize: 12.5 }}>±{Math.round(myLoc.acc)} m · {timeAgo(myLoc.ts)}</div>
            </>
          ) : <div style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 14 }}><Loader2 size={16} className="spin" /> Nunggu sinyal GPS… keluar ke tempat terbuka biar cepet.</div>}
        </div>
        <div className="section-title">Kirim ke</div>
        {people.length ? (
          <div className="list">
            {people.map(p => (
              <Press key={p.uid} className="row" onClick={() => toggle(p.uid)}>
                <Avatar name={p.name} color={p.color} size={38} />
                <div className="grow"><div className="t1">{p.name}</div><div className="t2">{prettyPhone(p.phone)}</div></div>
                <span style={{ width: 26, height: 26, borderRadius: 8, border: '2px solid var(--line2)', display: 'grid', placeItems: 'center', background: picked.has(p.uid) ? 'var(--primary)' : 'transparent', borderColor: picked.has(p.uid) ? 'var(--primary)' : undefined }}>{picked.has(p.uid) && <Check size={16} color="var(--primary-ink)" strokeWidth={3} />}</span>
              </Press>
            ))}
          </div>
        ) : <p className="muted" style={{ fontSize: 13.5 }}>Belum ada anggota yang nomor HP-nya kesimpen. Kamu tetap bisa pilih penerima sendiri di aplikasi SMS.</p>}
        <button className={`btn ${sos ? 'danger' : 'primary'} block wiz-big`} style={{ marginTop: 14 }} disabled={!myLoc} onClick={send}><Send size={20} /> {sos ? 'Kirim SOS' : 'Buka SMS'}</button>
        <div style={{ height: 6 }} />
      </div>
    </>
  );
}
