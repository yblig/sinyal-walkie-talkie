import React, { useState } from 'react';
import { Accessibility, Type, KeyRound, MoonStar, Megaphone, Waves, Gauge, Vibrate as VibrateIco, BatteryCharging, Smartphone, Download, Globe, Pencil, MapPin, Ghost, Crosshair, DoorOpen, Hand, Play, Volume2, Radio, Vibrate, Bell, Moon, Server, ShieldCheck, Info, Trash2, ChevronRight, Check, Wifi } from 'lucide-react';
import { useStore, S, set, setSetting, toast, DEFAULT_SETTINGS } from '../store.js';
import { Avatar, Toggle, openSheet, confirmDialog, Press, Conn, Logo } from '../components/ui.jsx';
import { EditProfileSheet } from '../components/sheets.jsx';
import { BackupSheet } from '../components/Backup.jsx';
import { speak } from '../service.js';
import { BROKERS } from '../lib/net.js';
import { prettyPhone, isWeb, APP_URL, WEB_URL, openExternal, shareText } from '../lib/device.js';
import { restartLocation, stopLocation, startLocation } from '../lib/location.js';
import { reconnect, wipeAll, publishMember } from '../service.js';
import { storage } from '../lib/storage.js';
import { clear as idbClear } from 'idb-keyval';
import { sfx, tapFx } from '../lib/sfx.js';
import { startRoomLoop, stopRoomLoop } from '../lib/rooms.js';
import { keepAliveSupported, batteryExempt, requestBatteryExemption } from '../lib/keepalive.js';
import { useEffect } from 'react';

function Row({ icon: Icon, color = 'var(--text2)', bg = 'var(--surface2)', title, sub, right, onClick }) {
  const C = onClick ? Press : 'div';
  return (
    <C className="row" onClick={onClick}>
      <div className="row-ico" style={{ background: bg, color }}><Icon size={18} /></div>
      <div className="grow"><div className="t1" style={{ fontSize: 14.5 }}>{title}</div>{sub && <div className="t2">{sub}</div>}</div>
      {right}
    </C>
  );
}

function ChoiceSheet({ title, options, value, onPick, close, footer }) {
  return (
    <>
      <h3>{title}</h3>
      <div className="list" style={{ marginTop: 12 }}>
        {options.map(o => (
          <Press key={o.id} className="row" onClick={() => { onPick(o.id); sfx('confirm'); close(); }}>
            <div className="grow"><div className="t1">{o.label}</div>{o.sub && <div className="t2">{o.sub}</div>}</div>
            {value === o.id && <Check size={18} color="var(--primary)" />}
          </Press>
        ))}
      </div>
      {footer}
    </>
  );
}

function ServerSheet({ close }) {
  const st = S().settings;
  const [custom, setCustom] = useState(st.customBroker || 'wss://');
  const pick = id => { setSetting('broker', id); setTimeout(reconnect, 50); toast('Pindah server…'); };
  return (
    <ChoiceSheet title="Server radio" value={st.broker} close={close} onPick={pick}
      options={Object.entries(BROKERS).map(([id, b]) => ({ id, label: b.name, sub: b.url.replace('wss://', '') }))}
      footer={<>
        <p className="muted" style={{ fontSize: 12.5, margin: '12px 2px', lineHeight: 1.5 }}>Semua anggota grup harus pakai server yang sama. Isi pesan tetap terenkripsi, server cuma lihat data acak.</p>
        <div style={{ display: 'flex', gap: 8 }}>
          <input className="input mono" style={{ fontSize: 13, height: 46 }} value={custom} onChange={e => setCustom(e.target.value)} placeholder="wss://server:port/mqtt" />
          <button className="btn secondary" style={{ height: 46 }} onClick={() => { if (!/^wss?:\/\//.test(custom)) { sfx('error'); return; } setSetting('customBroker', custom); pick('custom'); close(); }}>Pakai</button>
        </div>
      </>} />
  );
}

function SecuritySheet() {
  return (
    <>
      <h3>Keamanan Sinyal</h3>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginTop: 12, fontSize: 14, lineHeight: 1.55 }} className="sheet-body">
        {[
          ['Enkripsi end-to-end', 'Suara, lokasi, ruangan dan denah dienkripsi AES-256-GCM pakai kunci grup. Kuncinya cuma ada di HP anggota (di dalam kode undangan).'],
          ['Lokasi cuma buat grup', 'Lokasi kamu nggak pernah dikirim ke luar grup. Matikan "Bagikan lokasi" kapan aja buat mode hantu.'],
          ['Undangan pribadi', 'Undangan dari kontak dienkripsi khusus buat penerimanya (ECDH P-256).'],
          ['Kontak aman', 'Nomor HP diubah jadi sidik acak (SHA-256) sebelum dicek. Daftar kontak kamu nggak pernah diunggah.'],
          ['Pesan sementara', 'Pesan suara otomatis dihapus dari server setelah 24 jam.'],
          ['Yang perlu diingat', 'Siapa pun yang punya kode undangan bisa gabung, jadi bagikan cuma ke orang yang dipercaya. Nomor HP nggak diverifikasi lewat SMS.']
        ].map(([t, d]) => (
          <div key={t} style={{ display: 'flex', gap: 12 }}><ShieldCheck size={20} color="var(--green)" style={{ flexShrink: 0, marginTop: 2 }} /><div><b>{t}</b><div className="muted">{d}</div></div></div>
        ))}
        <div style={{ height: 8 }} />
      </div>
    </>
  );
}

export default function Profile() {
  const me = useStore(s => s.profile);
  const st = useStore(s => s.settings);
  const myLoc = useStore(s => s.myLoc);
  const locStatus = useStore(s => s.locStatus);
  const groups = useStore(s => Object.keys(s.groups).length);
  const [exempt, setExempt] = useState(true);
  useEffect(() => { batteryExempt().then(setExempt); const t = setInterval(() => batteryExempt().then(setExempt), 4000); return () => clearInterval(t); }, []);

  const toggle = (k, after) => v => { setSetting(k, v); after?.(v); };

  async function reset() {
    if (!(await confirmDialog({ title: 'Hapus semua data?', text: 'Profil, grup, pesan dan denah di HP ini bakal dihapus. Nggak bisa dibalikin.', ok: 'Hapus semua', danger: true }))) return;
    await wipeAll();
    await idbClear();
    for (const k of ['profile', 'identity', 'groups', 'members', 'messages', 'settings', 'contacts', 'invites', 'plans', 'myRoom', 'onboarded']) storage.remove?.('st:' + k);
    set({ onboarded: false, profile: null, identity: null, groups: {}, members: {}, messages: {}, plans: {}, invites: [], contacts: { synced: false, syncedAt: 0, list: [], found: {} }, settings: { ...DEFAULT_SETTINGS } });
    setTimeout(() => location.reload(), 300);
  }

  return (
    <>
      <div className="header"><div className="title"><h1>Profil</h1><div className="sub"><Conn /></div></div></div>
      <div className="scroll tab-pad">
        <div className="pad">
          <Press className="card" style={{ padding: 16, display: 'flex', gap: 14, alignItems: 'center', width: '100%', textAlign: 'left' }} onClick={() => openSheet(EditProfileSheet)}>
            <Avatar name={me.name} color={me.color} size={64} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <b style={{ fontFamily: 'var(--display)', fontSize: 20 }}>{me.name}</b>
              {me.status && <div style={{ fontSize: 13, fontWeight: 600 }}>💬 {me.status}</div>}
              <div className="muted" style={{ fontSize: 13.5 }}>{me.phone ? prettyPhone(me.phone) : 'Nomor belum diisi'}</div>
              <div className="muted" style={{ fontSize: 12.5 }}>{groups} grup</div>
            </div>
            <Pencil size={18} className="muted" />
          </Press>

          <div className="section-title">Lokasi</div>
          <div className="list">
            <Row icon={st.shareLocation ? MapPin : Ghost} color={st.shareLocation ? 'var(--green)' : 'var(--muted)'} bg={st.shareLocation ? 'var(--green-soft)' : 'var(--surface2)'}
              title="Bagikan lokasi ke grup" sub={st.shareLocation ? (locStatus === 'denied' ? 'Izin lokasi ditolak' : myLoc ? `Aktif · akurasi ±${Math.round(myLoc.acc)} m` : 'Nyari sinyal GPS…') : 'Mode hantu, lokasi disembunyikan'}
              right={<Toggle on={st.shareLocation} onChange={toggle('shareLocation', v => { v ? startLocation() : stopLocation(); setTimeout(() => Object.keys(S().groups).forEach(publishMember), 100); })} />} />
            <Row icon={Crosshair} title="Akurasi tinggi" sub="GPS + Wi-Fi + sensor, paling presisi (lebih boros baterai)" right={<Toggle on={st.highAccuracy} onChange={toggle('highAccuracy', () => restartLocation())} />} />
            <Row icon={VibrateIco} title="Goyang HP buat SOS" sub="Goyang keras 3x → hitung mundur SOS" right={<Toggle on={st.shakeSos} onChange={toggle('shakeSos')} />} />
            <Row icon={DoorOpen} title="Deteksi ruangan" sub="Tebak ruangan dari sinyal Wi-Fi denah kamu" right={<Toggle on={st.roomDetect} onChange={toggle('roomDetect', v => (v ? startRoomLoop() : stopRoomLoop()))} />} />
          </div>

          <div className="section-title">Tampilan</div>
          <div className="list">
            <Row icon={Accessibility} color="var(--primary)" bg="var(--primary-soft)" title="Mode Simpel" sub="Tombol & tulisan gede, menu lebih sedikit. Cocok buat orang tua." right={<Toggle on={st.simple} onChange={toggle('simple', v => { if (v && st.textSize < 1.2) setSetting('textSize', 1.2); if (!v) setSetting('textSize', 1); })} />} />
            <Row icon={Type} title="Ukuran teks" sub={{ 1: 'Normal', 1.12: 'Besar', 1.2: 'Lebih besar', 1.3: 'Sangat besar' }[st.textSize] || 'Normal'} right={<ChevronRight size={18} className="muted" />}
              onClick={() => openSheet(ChoiceSheet, { title: 'Ukuran teks', value: st.textSize, onPick: v => setSetting('textSize', v), options: [{ id: 1, label: 'Normal' }, { id: 1.12, label: 'Besar' }, { id: 1.2, label: 'Lebih besar' }, { id: 1.3, label: 'Sangat besar' }] })} />
          </div>

          <div className="section-title">Latar belakang</div>
          <div className="list">
            {keepAliveSupported ? <>
              <Row icon={Smartphone} color="var(--green)" bg="var(--green-soft)" title="Tetap aktif pas app ditutup" sub="Pesan & lokasi tetap jalan. Ada notifikasi “Sinyal aktif”." right={<Toggle on={st.background} onChange={toggle('background')} />} />
              {!exempt && <Row icon={BatteryCharging} color="var(--yellow)" bg="color-mix(in srgb, var(--yellow) 15%, transparent)" title="Matikan penghemat baterai buat Sinyal" sub="Biar HP nggak matiin radio pas layar mati" right={<ChevronRight size={18} className="muted" />} onClick={requestBatteryExemption} />}
            </> : <Row icon={Smartphone} title="Di browser, Sinyal cuma jalan pas web dibuka" sub="Lokasi terakhir kamu tetap kesimpen buat grup. Buat jalan di latar, pakai APK Android." />}
          </div>

          <div className="section-title">Radio</div>
          <div className="list">
            <Row icon={Hand} title="Mode tombol PTT" sub={st.pttMode === 'hold' ? 'Tahan buat ngomong' : 'Ketuk mulai, ketuk lagi kirim'}
              right={<ChevronRight size={18} className="muted" />}
              onClick={() => openSheet(ChoiceSheet, { title: 'Mode tombol PTT', value: st.pttMode, onPick: v => setSetting('pttMode', v), options: [{ id: 'hold', label: 'Tahan buat ngomong', sub: 'Kayak walkie-talkie asli' }, { id: 'tap', label: 'Ketuk mulai / ketuk kirim', sub: 'Enak buat ngomong panjang' }] })} />
            <Row icon={Play} title="Putar otomatis" sub="Pesan masuk langsung bunyi" right={<Toggle on={st.autoplay} onChange={toggle('autoplay')} />} />
            <Row icon={Radio} title="Bunyi radio" sub="Squelch, beep PTT & roger" right={<Toggle on={st.beeps} onChange={toggle('beeps')} />} />
            <Row icon={Waves} title="Efek suara radio" sub="Suara pesan kayak HT beneran" right={<Toggle on={st.radioFx} onChange={toggle('radioFx')} />} />
            <Row icon={Gauge} title="Kecepatan putar" sub={`${st.speed || 1}x`} right={<ChevronRight size={18} className="muted" />}
              onClick={() => openSheet(ChoiceSheet, { title: 'Kecepatan putar', value: st.speed || 1, onPick: v => setSetting('speed', v), options: [{ id: 1, label: '1x normal' }, { id: 1.5, label: '1.5x' }, { id: 2, label: '2x cepat' }] })} />
            <Row icon={Megaphone} title="Sebut nama pengirim" sub="“Dari Mama” dibacain sebelum pesan suara" right={<Toggle on={st.announce} onChange={toggle('announce', v => v && speak('Dari Sinyal'))} />} />
            <Row icon={Megaphone} title="Bacain chat" sub="Pesan ketik dibacain pakai suara" right={<Toggle on={st.tts} onChange={toggle('tts', v => v && speak('Pesan bakal dibacain'))} />} />
            <Row icon={MoonStar} title="Jam tenang" sub={st.quiet ? `${String(st.quietFrom).padStart(2, '0')}.00–${String(st.quietTo).padStart(2, '0')}.00 · nggak bunyi (SOS tetap bunyi)` : 'Mati'} right={<ChevronRight size={18} className="muted" />}
              onClick={() => openSheet(ChoiceSheet, { title: 'Jam tenang', value: st.quiet ? `${st.quietFrom}-${st.quietTo}` : 'off', onPick: v => { if (v === 'off') setSetting('quiet', false); else { const [a, b] = v.split('-').map(Number); setSetting('quiet', true); setSetting('quietFrom', a); setSetting('quietTo', b); } }, options: [{ id: 'off', label: 'Mati' }, { id: '21-6', label: '21.00 – 06.00' }, { id: '22-6', label: '22.00 – 06.00' }, { id: '23-5', label: '23.00 – 05.00' }, { id: '0-7', label: '00.00 – 07.00' }] })} />
          </div>

          <div className="section-title">Umum</div>
          <div className="list">
            <Row icon={Volume2} title="Efek suara" right={<Toggle on={st.sfx} onChange={toggle('sfx')} />} />
            <Row icon={Vibrate} title="Getar" right={<Toggle on={st.haptics} onChange={toggle('haptics')} />} />
            <Row icon={Bell} title="Notifikasi" sub="Pas app di latar belakang" right={<Toggle on={st.notif} onChange={toggle('notif')} />} />
            <Row icon={Moon} title="Tema" sub={{ dark: 'Gelap', light: 'Terang', system: 'Ikut sistem' }[st.theme]} right={<ChevronRight size={18} className="muted" />}
              onClick={() => openSheet(ChoiceSheet, { title: 'Tema', value: st.theme, onPick: v => setSetting('theme', v), options: [{ id: 'dark', label: 'Gelap' }, { id: 'light', label: 'Terang' }, { id: 'system', label: 'Ikut sistem' }] })} />
            <Row icon={Server} title="Server radio" sub={st.broker === 'custom' ? st.customBroker : BROKERS[st.broker]?.name} right={<ChevronRight size={18} className="muted" />} onClick={() => openSheet(ServerSheet)} />
          </div>

          <div className="section-title">Tentang</div>
          <div className="list">
            {isWeb ? <Row icon={Download} title="Download APK Android" sub="Versi aplikasi: kontak & deteksi Wi-Fi ruangan" right={<ChevronRight size={18} className="muted" />} onClick={() => openExternal(APP_URL)} />
              : <Row icon={Globe} title="Versi web (iPhone & laptop)" sub={WEB_URL.replace('https://', '')} right={<ChevronRight size={18} className="muted" />} onClick={() => shareText(`Sinyal versi web (iPhone/laptop): ${WEB_URL}`)} />}
            <Row icon={KeyRound} title="Kode cadangan" sub="Pindah HP tanpa kehilangan grup" right={<ChevronRight size={18} className="muted" />} onClick={() => openSheet(BackupSheet)} />
            <Row icon={ShieldCheck} color="var(--green)" bg="var(--green-soft)" title="Keamanan & privasi" right={<ChevronRight size={18} className="muted" />} onClick={() => openSheet(SecuritySheet)} />
            <Row icon={Wifi} title="Soal akurasi lokasi" sub="GPS HP akurat 3–10 m di luar. Di dalam rumah pakai Denah + Wi-Fi." />
            <Row icon={Trash2} color="var(--danger)" bg="var(--danger-soft)" title={<span style={{ color: 'var(--danger)' }}>Hapus semua data</span>} onClick={reset} />
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6, padding: '24px 0 8px' }} className="muted">
            <Logo size={34} />
            <span style={{ fontSize: 12 }}>Sinyal v{__APP_VERSION__} · walkie-talkie tim</span>
          </div>
        </div>
      </div>
    </>
  );
}
