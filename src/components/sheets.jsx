import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { motion } from 'framer-motion';
import { Flag, Trash2, Plus, Compass, Share2 as ShareIco, Check, ClipboardPaste, Copy, Share2, UserPlus, Loader2, Navigation, MapPin, BatteryMedium, Clock, DoorOpen, Send, Radio, Users } from 'lucide-react';
import { useStore, S, COLORS, toast, isOnline, EMPTY, EMPTY_A, useShallow2, setSetting } from '../store.js';
import { Avatar, Press, openSheet } from './ui.jsx';
import { sfx, buzz, tapFx } from '../lib/sfx.js';
import { inviteCode, parseInviteCode } from '../lib/crypto.js';
import { createGroup, joinWithKey, sendInvite, channelNumber, frequency, createProfile, savePlaces, setMeet } from '../service.js';
import { openSms, copyText, shareText, readClipboard, APP_URL, WEB_URL, joinLink, nameFromLink, phoneFromLocal, phoneToLocal, prettyPhone, openExternal } from '../lib/device.js';
import { distM, fmtDist, timeAgo, mapsLink, fmtCoord, bearing, moveLabel, shareLocationText, trailDistance, todayDistance } from '../lib/location.js';
import MapView from './MapView.jsx';
import { randId } from '../lib/crypto.js';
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
          <div className="muted" style={{ fontSize: 13.5 }}>{online ? 'Online sekarang' : `Terakhir aktif ${timeAgo(card.ts)}`}{moveLabel(card.loc) ? ` · ${moveLabel(card.loc).i} ${moveLabel(card.loc).t}` : ''}</div>
          {card.status && <div style={{ fontSize: 13.5, marginTop: 3, fontWeight: 600 }}>💬 {card.status}</div>}
        </div>
      </div>
      <div className="stat-grid" style={{ marginBottom: 14 }}>
        <div className="stat"><b>{d != null ? fmtDist(d) : '–'}</b><span>Jarak</span></div>
        <div className="stat"><b>{card.loc ? `±${Math.round(card.loc.acc)} m` : '–'}</b><span>Akurasi</span></div>
        <div className="stat"><b>{card.bat ? `${card.bat.level}%` : '–'}</b><span>{card.bat?.charging ? 'Ngecas' : 'Baterai'}</span></div>
      </div>
      <Press className="card" style={{ padding: '10px 12px', marginBottom: 12, display: 'flex', alignItems: 'center', gap: 10, width: '100%', textAlign: 'left' }} onClick={() => { close(); setTimeout(() => openSheet(TrailSheet, { gid, uid }), 300); }}>
        <span style={{ fontSize: 20 }}>👣</span>
        <div style={{ flex: 1 }}><b style={{ fontSize: 14 }}>Jejak hari ini · {fmtDist(uid === meUid ? todayDistance() : trailDistance(card.trail)) || '0 m'}</b><div className="muted" style={{ fontSize: 12 }}>Tap buat liat jalurnya di peta</div></div>
      </Press>
      <div className="list">
        <div className="row"><div className="row-ico" style={{ background: 'var(--primary-soft)', color: 'var(--primary)' }}><DoorOpen size={18} /></div>
          <div className="grow"><div className="t1">{card.room ? card.room.name : 'Ruangan nggak diketahui'}</div>
            <div className="t2">{card.room ? (card.room.manual ? 'Diatur manual' : `Deteksi Wi-Fi · yakin ${Math.round((card.room.conf || 0) * 100)}%`) : 'Belum ada denah / sinyal ruangan'}</div></div></div>
        <div className="row"><div className="row-ico" style={{ background: 'var(--green-soft)', color: 'var(--green)' }}><MapPin size={18} /></div>
          <div className="grow"><div className="t1">{card.loc ? `${card.loc.lat.toFixed(5)}, ${card.loc.lng.toFixed(5)}` : card.share === false ? 'Lokasi disembunyikan' : 'Belum ada lokasi'}</div>
            <div className="t2"><Clock size={12} />{card.loc ? `Diperbarui ${timeAgo(card.loc.ts)}` : '—'}</div></div></div>
      </div>
      {card.loc && (
        <div style={{ display: 'grid', gridTemplateColumns: uid !== meUid ? '1fr 1fr' : '1fr', gap: 10, marginTop: 16 }}>
          {uid !== meUid && <button className="btn primary" onClick={() => { tapFx(); close(); setTimeout(() => openSheet(FinderSheet, { gid, uid }), 300); }}><Compass size={18} /> Cari arah</button>}
          {uid !== meUid && <button className="btn secondary" onClick={() => { tapFx(); openExternal(mapsLink(card.loc.lat, card.loc.lng)); }}><Navigation size={18} /> Google Maps</button>}
          <button className="btn secondary" style={{ gridColumn: uid !== meUid ? 'span 2' : undefined }} onClick={() => { tapFx(); shareText(shareLocationText(card.name, card.loc), 'Lokasi'); }}><ShareIco size={18} /> Bagikan lokasi</button>
          {card.phone && uid !== meUid && <button className="btn secondary" style={{ gridColumn: 'span 2' }} onClick={() => { window.location.href = `tel:+${card.phone}`; }}>📞 Telepon {card.name}</button>}
        </div>
      )}
    </>
  );
}

export function EditProfileSheet({ close }) {
  const p = S().profile;
  const [name, setName] = useState(p.name);
  const [phone, setPhone] = useState(phoneToLocal(p.phone));
  const [color, setColor] = useState(p.color);
  const [status, setStatus] = useState(p.status || '');
  const [emoji, setEmoji] = useState(p.emoji || '');
  const [err, setErr] = useState('');
  async function save() {
    if (name.trim().length < 2) { setErr('Nama minimal 2 huruf'); sfx('error'); return; }
    const n = phone.trim() ? phoneFromLocal(phone) : '';
    if (phone.trim() && !n) { setErr('Nomor HP belum bener'); sfx('error'); return; }
    S().profile.emoji !== (emoji || undefined) && (await import('../store.js')).set({ profile: { ...S().profile, emoji: emoji || undefined } });
    await createProfile({ name, phone: n, color, status: status.trim().slice(0, 40) });
    sfx('success'); buzz('success'); toast('Profil disimpan', 'ok'); close();
  }
  return (
    <>
      <h3>Edit profil</h3>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 12 }}>
        <div style={{ display: 'grid', placeItems: 'center' }}><Avatar name={name || '?'} color={color} emoji={emoji} size={72} /></div>
        <div className="chip-row" style={{ justifyContent: 'center' }}>{['', '😎', '🦊', '🐯', '🐼', '🐸', '🦁', '👻', '🤖', '👽', '🐱', '🐶', '🦄', '🌸', '⚡'].map(e => <Press key={e || 'x'} className={`chip ${emoji === e ? 'on' : ''}`} style={{ height: 38, fontSize: 18, padding: '0 10px' }} onClick={() => setEmoji(e)}>{e || 'Inisial'}</Press>)}</div>
        <div className="field"><label>Nama</label><input className="input" value={name} maxLength={24} onChange={e => { setName(e.target.value); setErr(''); }} /></div>
        <div className="field"><label>Nomor HP</label><div className="input-wrap"><span className="prefix">+{S().settings.countryCode}</span><input inputMode="tel" value={phone} onChange={e => { setPhone(e.target.value); setErr(''); }} /></div></div>
        <div className="field"><label>Status (kelihatan sama grup)</label>
          <input className="input" value={status} maxLength={40} placeholder="contoh: Lagi kerja" onChange={e => setStatus(e.target.value)} />
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 4 }}>{['Lagi kerja', 'Di sekolah', 'Lagi nyetir', 'Tidur', 'Di rumah', ''].map(t => <Press key={t || 'x'} className={`chip ${status === t ? 'on' : ''}`} style={{ height: 30, fontSize: 12 }} onClick={() => setStatus(t)}>{t || 'Kosongin'}</Press>)}</div>
        </div>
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
    const med = S().settings.med;
    const medTxt = sos && med ? `\nInfo medis: ${[med.blood && 'gol. darah ' + med.blood, med.allergy && 'alergi ' + med.allergy, med.meds && 'obat ' + med.meds].filter(Boolean).join(', ')}` : '';
    const body = `${sos ? 'SOS! ' : ''}Lokasi ${name} (jam ${t}, akurasi ±${Math.round(myLoc.acc)} m):\n${fmtCoord(myLoc.lat, myLoc.lng)}\nhttps://maps.google.com/?q=${myLoc.lat.toFixed(6)},${myLoc.lng.toFixed(6)}${sos ? '\nTolong, aku butuh bantuan.' : ''}${medTxt}\n- dikirim dari Sinyal`;
    sfx(sos ? 'ping' : 'confirm'); buzz(sos ? 'heavy' : 'success');
    openSms([...people.filter(p => picked.has(p.uid)).map(p => p.phone), ...(sos ? (S().settings.emergency || []).map(c => c.phone.replace(/\D/g, '')) : [])], body);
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

// Compass that points at a group member (device heading + bearing).
export function FinderSheet({ gid, uid, close }) {
  const card = useStore(s => s.members[gid]?.[uid]);
  const myLoc = useStore(s => s.myLoc);
  const [heading, setHeading] = useState(null);
  useEffect(() => {
    const on = e => {
      let h = null;
      if (e.webkitCompassHeading != null) h = e.webkitCompassHeading;
      else if (e.absolute && e.alpha != null) h = 360 - e.alpha;
      if (h != null) setHeading((h + (screen.orientation?.angle || 0)) % 360);
    };
    const ask = async () => { try { if (typeof DeviceOrientationEvent?.requestPermission === 'function') await DeviceOrientationEvent.requestPermission(); } catch { /* ignore */ } };
    ask();
    window.addEventListener('deviceorientationabsolute', on);
    window.addEventListener('deviceorientation', on);
    return () => { window.removeEventListener('deviceorientationabsolute', on); window.removeEventListener('deviceorientation', on); };
  }, []);
  if (!card) return null;
  const ok = card.loc && myLoc;
  const b = ok ? bearing(myLoc, card.loc) : 0;
  const d = ok ? distM(myLoc, card.loc) : null;
  const rot = heading == null ? b : b - heading;
  const near = d != null && d < Math.max(8, (myLoc?.acc || 0) + (card.loc?.acc || 0));
  return (
    <>
      <h3>Cari {card.name}</h3>
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10, padding: '10px 0 6px' }}>
        {ok ? <>
          <div className="compass">
            <div className="compass-ring" style={{ transform: `rotate(${-(heading || 0)}deg)` }}><span>U</span></div>
            <motion.div className="compass-arrow" animate={{ rotate: rot }} transition={{ type: 'spring', damping: 20, stiffness: 120 }} style={{ '--c': card.color }} />
            <Avatar name={card.name} color={card.color} size={56} />
          </div>
          <b style={{ fontFamily: 'var(--display)', fontSize: 34 }}>{near ? 'Udah deket!' : fmtDist(d)}</b>
          <div className="muted" style={{ fontSize: 13.5, textAlign: 'center' }}>{heading == null ? 'Kompas HP nggak kebaca, panah nunjuk arah dari utara.' : 'Arahin HP ikutin panah.'} Lokasi {card.name} {timeAgo(card.loc.ts)} · ±{Math.round(card.loc.acc)} m</div>
        </> : <p className="muted">Lokasi kamu atau {card.name} belum ada.</p>}
      </div>
    </>
  );
}

// Saved places with arrive/leave alerts.
export function PlacesSheet({ gid, at, close }) {
  const g = useStore(s => s.groups[gid]);
  const myLoc = useStore(s => s.myLoc);
  const [name, setName] = useState('');
  const [r, setR] = useState(100);
  const places = g?.places || [];
  const point = at || myLoc;
  async function add() {
    if (!point || name.trim().length < 2) { sfx('error'); return; }
    await savePlaces(gid, [...places, { id: randId(4), name: name.trim().slice(0, 24), lat: +point.lat.toFixed(6), lng: +point.lng.toFixed(6), r }]);
    sfx('success'); toast(`${name.trim()} disimpan. Tim dapet kabar pas ada yang sampai/pergi`, 'ok', 3500); setName('');
  }
  return (
    <>
      <h3>Tempat penting</h3>
      <p className="muted" style={{ fontSize: 13.5, marginBottom: 12 }}>Semua anggota dapet notif pas ada yang sampai atau pergi dari tempat ini.</p>
      <div className="sheet-body">
        {places.length > 0 && <div className="list" style={{ marginBottom: 14 }}>
          {places.map(p => (
            <div className="row" key={p.id}>
              <div className="row-ico" style={{ background: 'var(--cyan-soft)', color: 'var(--cyan)' }}><MapPin size={18} /></div>
              <div className="grow"><div className="t1">{p.name}</div><div className="t2">radius {p.r} m{myLoc ? ` · ${fmtDist(distM(myLoc, p))} dari kamu` : ''}</div></div>
              <button className="icon-btn ghost" aria-label="Pengingat" onClick={() => {
                const cur = (S().settings.reminders || {})[p.id] || '';
                const note = window.prompt(`Ingetin kamu apa pas sampai di ${p.name}? (kosongin buat hapus)`, cur);
                if (note === null) return;
                const r = { ...(S().settings.reminders || {}) };
                if (note.trim()) r[p.id] = note.trim().slice(0, 80); else delete r[p.id];
                setSetting('reminders', r); sfx('confirm'); toast(note.trim() ? `Pengingat dipasang di ${p.name}` : 'Pengingat dihapus', 'ok');
              }}>{(S().settings.reminders || {})[p.id] ? '🔔' : '🔕'}</button>
              <button className="icon-btn ghost" onClick={async () => { await savePlaces(gid, places.filter(x => x.id !== p.id)); sfx('cancel'); }}><Trash2 size={17} color="var(--danger)" /></button>
            </div>
          ))}
        </div>}
        <div className="field"><label>Tambah tempat {at ? '(titik yang kamu tekan di peta)' : '(lokasi kamu sekarang)'}</label>
          <input className="input" placeholder="contoh: Rumah, Sekolah, Kantor Papa" value={name} maxLength={24} onChange={e => setName(e.target.value)} /></div>
        <div style={{ display: 'flex', gap: 8, margin: '10px 0 14px' }}>
          {[50, 100, 200, 500].map(v => <Press key={v} className={`chip ${r === v ? 'on' : ''}`} onClick={() => setR(v)}>{v} m</Press>)}
        </div>
        <button className="btn primary block" disabled={!point || name.trim().length < 2} onClick={add}><Plus size={18} /> {point ? 'Simpan tempat' : 'Nunggu GPS…'}</button>
        <div style={{ height: 10 }} />
      </div>
    </>
  );
}

// Long-press on the map.
export function MapPointSheet({ gid, at, close }) {
  const [label, setLabel] = useState('');
  return (
    <>
      <h3>Titik ini</h3>
      <div className="mono muted" style={{ fontSize: 13, marginBottom: 12 }}>{fmtCoord(at.lat, at.lng)}</div>
      <input className="input" placeholder="Nama titik kumpul (opsional)" value={label} maxLength={24} onChange={e => setLabel(e.target.value)} />
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 12 }}>
        <button className="btn primary block" onClick={async () => { await setMeet(gid, { lat: +at.lat.toFixed(6), lng: +at.lng.toFixed(6), label: label.trim() || 'Titik kumpul' }); sfx('success'); close(); }}><Flag size={18} /> Jadikan titik kumpul</button>
        <button className="btn secondary block" onClick={() => { close(); setTimeout(() => openSheet(PlacesSheet, { gid, at }), 300); }}><MapPin size={18} /> Simpan sebagai tempat</button>
        <button className="btn ghost block" onClick={() => { openExternal(mapsLink(at.lat, at.lng)); }}><Navigation size={18} /> Arahkan ke sini</button>
      </div>
    </>
  );
}

// A member's breadcrumb trail on a small map.
export function TrailSheet({ gid, uid }) {
  const card = useStore(s => s.members[gid]?.[uid]);
  if (!card) return null;
  const d = trailDistance(card.trail);
  return (
    <>
      <h3>👣 Jejak {card.name}</h3>
      <p className="muted" style={{ fontSize: 13, marginBottom: 10 }}>{(card.trail || []).length} titik · {fmtDist(d) || '0 m'} hari ini (12 jam terakhir)</p>
      <div style={{ height: 380, borderRadius: 18, overflow: 'hidden', position: 'relative', display: 'flex', border: '1px solid var(--line)' }}>
        <MapView people={[{ key: uid, uid, gid, card }]} fitKey={'trail' + uid} onSelect={() => {}} />
      </div>
    </>
  );
}
