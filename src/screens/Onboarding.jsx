import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Mic, MapPin, Contact, Bell, ChevronRight, Check, ShieldCheck } from 'lucide-react';
import { set, S, COLORS } from '../store.js';
import { Avatar, Logo, RadioArt, MapArt, HouseArt, Press } from '../components/ui.jsx';
import { sfx, tapFx, buzz } from '../lib/sfx.js';
import { phoneFromLocal, phoneToLocal, requestNotif } from '../lib/device.js';
import { requestLocationPermission } from '../lib/location.js';
import { ensureMic, releaseMicSoon } from '../lib/voice.js';
import { createProfile } from '../service.js';

const SLIDES = [
  { art: <RadioArt size={190} />, title: 'Tahan, ngomong, lepas.', text: 'Kirim suara ke tim kamu kayak walkie-talkie beneran. Pesan masuk langsung diputar, lengkap sama bunyi "roger".' },
  { art: <MapArt size={190} />, title: 'Lihat lokasi tim, cuma di grup.', text: 'Lokasi baru kelihatan setelah kalian satu grup. Semua pesan dan lokasi dienkripsi end-to-end, server pun nggak bisa baca.' },
  { art: <HouseArt size={190} />, title: 'Sampai tahu ruangannya.', text: 'Gambar denah rumah sendiri, rekam sinyal Wi-Fi tiap ruangan, dan tim bisa lihat kamu lagi di Kamar atau Dapur.' }
];

export default function Onboarding() {
  const [step, setStep] = useState(0);
  const [name, setName] = useState(S().profile?.name || '');
  const [phone, setPhone] = useState(phoneToLocal(S().profile?.phone));
  const [color, setColor] = useState(S().profile?.color || COLORS[0]);
  const [err, setErr] = useState('');
  const [perm, setPerm] = useState({});
  const [busy, setBusy] = useState(false);

  const next = () => { tapFx(); setStep(s => s + 1); };

  async function saveProfile() {
    if (name.trim().length < 2) { setErr('Nama minimal 2 huruf'); sfx('error'); buzz('error'); return; }
    const n = phone.trim() ? phoneFromLocal(phone) : '';
    if (phone.trim() && !n) { setErr('Nomor HP belum bener'); sfx('error'); buzz('error'); return; }
    setBusy(true);
    await createProfile({ name, phone: n, color });
    setBusy(false);
    sfx('confirm');
    setStep(4);
  }

  async function ask(kind) {
    tapFx();
    let ok = false;
    try {
      if (kind === 'mic') { await ensureMic(); releaseMicSoon(1000); ok = true; }
      if (kind === 'loc') ok = await requestLocationPermission();
      if (kind === 'notif') { await requestNotif(); ok = true; }
    } catch { ok = false; }
    setPerm(p => ({ ...p, [kind]: ok ? 'ok' : 'no' }));
    ok ? sfx('success') : sfx('error');
  }

  function finish() { sfx('success'); buzz('success'); set({ onboarded: true }); }

  return (
    <div className="ob">
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <Logo size={36} />
        <b style={{ fontFamily: 'var(--display)', fontSize: 20 }}>Sinyal</b>
        <span style={{ flex: 1 }} />
        {step < 3 && <button className="btn ghost sm" onClick={() => { tapFx(); setStep(3); }}>Lewati</button>}
      </div>
      <AnimatePresence mode="wait">
        <motion.div key={step} initial={{ opacity: 0, x: 40 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -40 }} transition={{ duration: .25 }}
          style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
          {step < 3 && (
            <>
              <div className="ob-slide">
                <div className="ob-art">
                  <motion.div animate={{ y: [0, -8, 0] }} transition={{ repeat: Infinity, duration: 3.2, ease: 'easeInOut' }}>{SLIDES[step].art}</motion.div>
                </div>
                <div className="ob-text">
                  <h1>{SLIDES[step].title}</h1>
                  <p className="lead">{SLIDES[step].text}</p>
                </div>
              </div>
              <div style={{ height: 22 }} />
              <div className="dots">{SLIDES.map((_, i) => <i key={i} className={i === step ? 'on' : ''} />)}</div>
              <div style={{ height: 20 }} />
              <button className="btn primary block" onClick={next}>{step === 2 ? 'Mulai' : 'Lanjut'} <ChevronRight size={18} /></button>
            </>
          )}
          {step === 3 && (
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 16, paddingTop: 26, overflowY: 'auto' }}>
              <h1>Kenalin diri kamu</h1>
              <p className="lead" style={{ marginTop: -6 }}>Nama ini yang dilihat tim. Nomor HP dipakai biar teman bisa nemuin kamu dari kontak mereka.</p>
              <div style={{ display: 'grid', placeItems: 'center', padding: '6px 0' }}>
                <motion.div key={color} initial={{ scale: .8 }} animate={{ scale: 1 }}><Avatar name={name || 'S'} color={color} size={88} /></motion.div>
              </div>
              <div className="field">
                <label>Nama panggilan</label>
                <input className="input" value={name} maxLength={24} placeholder="contoh: Andi" onChange={e => { setName(e.target.value); setErr(''); }} />
              </div>
              <div className="field">
                <label>Nomor HP (opsional)</label>
                <div className="input-wrap"><span className="prefix">+62</span>
                  <input inputMode="tel" value={phone} placeholder="812 3456 7890" onChange={e => { setPhone(e.target.value.replace(/[^\d+ -]/g, '')); setErr(''); }} />
                </div>
              </div>
              <div className="field">
                <label>Warna kamu</label>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {COLORS.map(c => (
                    <Press key={c} onClick={() => setColor(c)} style={{ width: 34, height: 34, borderRadius: 17, background: c, display: 'grid', placeItems: 'center', boxShadow: color === c ? `0 0 0 3px var(--bg), 0 0 0 5px ${c}` : 'none' }}>
                      {color === c && <Check size={18} color="#fff" strokeWidth={3} />}
                    </Press>
                  ))}
                </div>
              </div>
              {err && <div className="err">{err}</div>}
              <div style={{ flex: 1 }} />
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 12.5 }} className="muted">
                <ShieldCheck size={16} color="var(--green)" /> Nomor kamu disimpan sebagai sidik acak (hash), bukan teks biasa.
              </div>
              <button className="btn primary block" disabled={busy} onClick={saveProfile}>Simpan & lanjut <ChevronRight size={18} /></button>
            </div>
          )}
          {step === 4 && (
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 14, paddingTop: 26 }}>
              <h1>Satu langkah lagi</h1>
              <p className="lead" style={{ marginTop: -4 }}>Izinin ini biar radio kamu jalan penuh. Bisa diubah kapan aja.</p>
              <div className="list" style={{ marginTop: 6 }}>
                {[
                  ['mic', Mic, 'Mikrofon', 'Buat ngirim pesan suara', 'var(--primary)'],
                  ['loc', MapPin, 'Lokasi', 'Lokasi akurat + deteksi ruangan', 'var(--green)'],
                  ['notif', Bell, 'Notifikasi', 'Kabar pas ada pesan masuk', 'var(--cyan)']
                ].map(([k, Icon, t, d, c]) => (
                  <div key={k} className="perm">
                    <div className="row-ico" style={{ background: `color-mix(in srgb, ${c} 16%, transparent)`, color: c }}><Icon size={20} /></div>
                    <div style={{ flex: 1 }}><div style={{ fontWeight: 650 }}>{t}</div><div className="muted" style={{ fontSize: 12.5 }}>{d}</div></div>
                    {perm[k] === 'ok' ? <span style={{ color: 'var(--green)', display: 'flex', gap: 4, alignItems: 'center', fontWeight: 650, fontSize: 13 }}><Check size={16} /> Aktif</span>
                      : <button className="btn secondary sm" onClick={() => ask(k)}>{perm[k] === 'no' ? 'Coba lagi' : 'Izinkan'}</button>}
                  </div>
                ))}
              </div>
              <div className="muted" style={{ display: 'flex', gap: 8, fontSize: 12.5, alignItems: 'center' }}><Contact size={15} /> Izin kontak diminta nanti pas kamu buka tab Kontak.</div>
              <div style={{ flex: 1 }} />
              <button className="btn primary block" onClick={finish}>Masuk ke Sinyal <ChevronRight size={18} /></button>
            </div>
          )}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}
