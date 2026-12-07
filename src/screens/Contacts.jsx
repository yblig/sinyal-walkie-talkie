import React, { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { RefreshCw, Search, Send, Share2, Loader2, UserSearch, ShieldCheck, Smartphone } from 'lucide-react';
import { useStore, S, set, toast } from '../store.js';
import { Avatar, Empty, ContactsArt, openSheet, Press } from '../components/ui.jsx';
import { PickGroupSheet } from '../components/sheets.jsx';
import { lookupPhones } from '../service.js';
import { readContacts, contactsAvailable, prettyPhone, shareText, APP_URL, WEB_URL, phoneFromLocal } from '../lib/device.js';
import { sfx, buzz, tapFx } from '../lib/sfx.js';

function addFound(phone, entry) {
  const c = S().contacts;
  const name = c.list.find(x => x.phone === phone)?.name;
  const prev = c.found[entry.hash];
  if (prev && prev.ts >= entry.ts && prev.contactName === name) return;
  set({ contacts: { ...S().contacts, found: { ...S().contacts.found, [entry.hash]: { ...entry, contactName: name || entry.contactName || prev?.contactName } } } });
}

export default function ContactsScreen() {
  const contacts = useStore(s => s.contacts);
  const conn = useStore(s => s.conn);
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState('');
  const [manual, setManual] = useState('');
  const [checking, setChecking] = useState(null);

  useEffect(() => {
    if (!contacts.list.length || conn !== 'online') return;
    let off = null;
    lookupPhones(contacts.list.map(c => c.phone), addFound).then(f => { off = f; });
    return () => off?.();
  }, [contacts.syncedAt, conn]);

  async function sync() {
    tapFx();
    setBusy(true);
    try {
      const list = await readContacts();
      set({ contacts: { ...S().contacts, synced: true, syncedAt: Date.now(), list } });
      sfx('success'); buzz('success');
      toast(`${list.length} nomor dicek`, 'ok');
    } catch (e) {
      sfx('error'); buzz('error');
      toast(e.message === 'DENIED' ? 'Izin kontak ditolak' : 'Gagal baca kontak', 'err');
    } finally { setBusy(false); }
  }

  async function checkManual() {
    const ph = phoneFromLocal(manual);
    if (!ph) { sfx('error'); toast('Nomornya belum bener', 'err'); return; }
    if (ph === S().profile.phone) { toast('Itu nomor kamu sendiri'); return; }
    tapFx();
    setChecking({ phone: ph, state: 'busy' });
    let found = false;
    const off = await lookupPhones([ph], (p, e) => { found = true; addFound(p, { ...e, contactName: e.name }); setChecking({ phone: ph, state: 'found', entry: e }); sfx('success'); });
    setTimeout(() => { off(); if (!found) { setChecking({ phone: ph, state: 'none' }); sfx('error'); } }, 5000);
  }

  const found = Object.values(contacts.found);
  const foundPhones = new Set(found.map(f => f.phone));
  const ql = q.trim().toLowerCase();
  const filt = x => !ql || (x.contactName || x.name || '').toLowerCase().includes(ql) || (x.phone || '').includes(ql.replace(/\D/g, '') || '§');
  const others = useMemo(() => contacts.list.filter(c => !foundPhones.has(c.phone)).filter(filt).slice(0, 300), [contacts.list, found.length, ql]);
  const fl = found.filter(filt).sort((a, b) => (a.contactName || a.name).localeCompare(b.contactName || b.name));
  const inviteText = name => `Hai${name ? ' ' + name.split(' ')[0] : ''}! Yuk pakai Sinyal, walkie-talkie buat tim kita. Bisa kirim suara + lihat lokasi (cuma di grup, terenkripsi).\niPhone / laptop: ${WEB_URL}\nAndroid (APK): ${APP_URL}`;

  return (
    <>
      <div className="header">
        <div className="title"><h1>Kontak</h1><div className="sub">{found.length} teman pakai Sinyal</div></div>
        {contactsAvailable() && contacts.synced && <button className="icon-btn" onClick={sync} aria-label="Sinkron">{busy ? <Loader2 size={19} className="spin" /> : <RefreshCw size={19} />}</button>}
      </div>
      <div className="scroll tab-pad">
        <div className="pad">
          {!contacts.synced && (
            <motion.div className="card" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} style={{ padding: 18, textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
              <ContactsArt size={130} />
              <h3 style={{ fontSize: 19 }}>Cari teman dari kontak</h3>
              <p className="muted" style={{ fontSize: 13.5, lineHeight: 1.5 }}>Sinyal ngecek nomor di kontak kamu buat nemuin siapa aja yang udah pakai. Nomor diubah jadi sidik acak dulu, nggak dikirim mentah.</p>
              {contactsAvailable() ? <button className="btn primary block" disabled={busy} onClick={sync}>{busy ? <Loader2 size={18} className="spin" /> : <RefreshCw size={18} />} Sinkron kontak</button>
                : <div className="muted" style={{ fontSize: 12.5, display: 'flex', gap: 6, alignItems: 'center' }}><Smartphone size={15} /> Sinkron kontak jalan di aplikasi Android. Di sini cek manual di bawah.</div>}
              <div style={{ fontSize: 12, display: 'flex', gap: 6, alignItems: 'center', color: 'var(--green)' }}><ShieldCheck size={14} /> Kontak nggak disimpan di server mana pun</div>
            </motion.div>
          )}

          <div className="section-title"><UserSearch size={14} /> Cek nomor</div>
          <div style={{ display: 'flex', gap: 8 }}>
            <div className="input-wrap" style={{ flex: 1 }}><span className="prefix">+{S().settings.countryCode}</span>
              <input inputMode="tel" placeholder="812 3456 7890" value={manual} onChange={e => { setManual(e.target.value); setChecking(null); }} onKeyDown={e => e.key === 'Enter' && checkManual()} /></div>
            <button className="btn primary" style={{ width: 56, padding: 0 }} disabled={!manual.trim() || checking?.state === 'busy'} onClick={checkManual} aria-label="Cek">{checking?.state === 'busy' ? <Loader2 size={19} className="spin" /> : <Search size={19} />}</button>
          </div>
          {checking && checking.state !== 'busy' && (
            <motion.div className="card" initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} style={{ marginTop: 10 }}>
              {checking.state === 'found' ? (
                <div className="row"><Avatar name={checking.entry.name} color={checking.entry.color} size={42} />
                  <div className="grow"><div className="t1">{checking.entry.name}</div><div className="t2" style={{ color: 'var(--green)' }}>Pakai Sinyal · {prettyPhone(checking.phone)}</div></div>
                  <button className="btn primary sm" onClick={() => { tapFx(); openSheet(PickGroupSheet, { entry: { ...checking.entry, phone: checking.phone } }); }}><Send size={15} /> Ajak</button></div>
              ) : (
                <div className="row"><div className="grow"><div className="t1">{prettyPhone(checking.phone)}</div><div className="t2">Belum pakai Sinyal (atau beda server)</div></div>
                  <button className="btn secondary sm" onClick={() => { tapFx(); shareText(inviteText(''), 'Undang ke Sinyal'); }}><Share2 size={15} /> Undang</button></div>
              )}
            </motion.div>
          )}

          {(contacts.synced || found.length > 0) && (
            <>
              {contacts.list.length > 8 && (
                <div className="input-wrap" style={{ marginTop: 18 }}><span className="prefix"><Search size={17} /></span>
                  <input placeholder="Cari nama atau nomor" value={q} onChange={e => setQ(e.target.value)} /></div>
              )}
              <div className="section-title" style={{ color: 'var(--green)' }}>Pakai Sinyal · {fl.length}</div>
              {fl.length ? (
                <div className="list">
                  {fl.map(f => (
                    <div className="row" key={f.hash}>
                      <Avatar name={f.name} color={f.color} size={44} />
                      <div className="grow"><div className="t1">{f.contactName || f.name}</div><div className="t2">“{f.name}” · {prettyPhone(f.phone)}</div></div>
                      <button className="btn secondary sm" onClick={() => { tapFx(); openSheet(PickGroupSheet, { entry: f }); }}><Send size={15} /> Ajak</button>
                    </div>
                  ))}
                </div>
              ) : <div className="card" style={{ padding: 16 }}><p className="muted" style={{ fontSize: 13.5 }}>{conn === 'online' ? 'Belum ada yang ketemu. Ajak teman install Sinyal dulu!' : 'Lagi offline, nyambung dulu buat ngecek.'}</p></div>}

              {others.length > 0 && <>
                <div className="section-title">Undang ke Sinyal · {contacts.list.length - found.length}</div>
                <div className="list">
                  {others.map(c => (
                    <div className="row" key={c.phone}>
                      <Avatar name={c.name} color="#5d6b63" size={40} />
                      <div className="grow"><div className="t1">{c.name}</div><div className="t2">{prettyPhone(c.phone)}</div></div>
                      <button className="btn ghost sm" onClick={() => { tapFx(); shareText(inviteText(c.name), 'Undang ke Sinyal'); }}><Share2 size={15} /> Undang</button>
                    </div>
                  ))}
                </div>
              </>}
            </>
          )}
          {!contacts.synced && !found.length && !contactsAvailable() && <div style={{ height: 10 }} />}
        </div>
      </div>
    </>
  );
}
