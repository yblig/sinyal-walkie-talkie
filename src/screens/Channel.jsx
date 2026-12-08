import { Capacitor } from '@capacitor/core';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { ArrowLeft, UserPlus, Radio as RadioIcon, Map as MapIcon, LayoutGrid, Users, Play, Pause, Bell, Siren, LogOut, Pencil, MapPinOff, DoorOpen, Plus, BatteryMedium, BatteryCharging, Navigation, Check, Wand2, Lock, CheckCheck, Clock3, Footprints, X, Loader2, Send, MessageSquare, ShieldCheck, MapPin, Search } from 'lucide-react';
import { useStore, S, isOnline, set, toast, myCurrentRoom, EMPTY, EMPTY_A, useShallow2, patchGroup } from '../store.js';
import { Avatar, Seg, Empty, RadioArt, HouseArt, MapArt, openSheet, confirmDialog, Press, Conn, ConnBanner, Toggle } from '../components/ui.jsx';
import { openInvite, MemberSheet, LcdBadge, SmsLocationSheet, PlacesSheet, MapPointSheet } from '../components/sheets.jsx';
import { setMeet } from '../service.js';
import { moveLabel, shareLocationText } from '../lib/location.js';
import { shareText } from '../lib/device.js';
import PTT from '../components/PTT.jsx';
import MapView, { TILES } from '../components/MapView.jsx';
import { saveArea } from '../lib/offlinemap.js';
import { SafeTimerSheet } from '../components/Safety.jsx';
import PlanCanvas, { RoomIcon } from '../components/PlanCanvas.jsx';
import { player, fmtDur, releaseMicSoon } from '../lib/voice.js';
import { msgLabel, setActiveGroup, sendPing, sendMsg, leaveGroup, renameGroup, frequency, channelNumber, addRoomSamples } from '../service.js';
import { FeedList, Composer, VoiceFxChip } from '../components/Feed.jsx';
import GameTab from '../game/GameTab.jsx';
import { useGame } from '../game/engine.js';
import { distM, fmtDist, timeAgo, fmtCoord } from '../lib/location.js';
import { randId } from '../lib/crypto.js';
import { wifiAvailable, teachCurrent, resetHistory, ROOM_TYPES } from '../lib/rooms.js';
import { nav } from '../nav.js';
import { sfx, buzz, tapFx } from '../lib/sfx.js';

// ---------------------------------------------------------------- radio
function CallSheet({ gid, close }) {
  const myLoc = useStore(s => s.myLoc);
  const g = S().groups[gid];
  const nearest = myLoc && (g?.places || []).map(p => ({ p, d: distM(myLoc, p) })).sort((a, b) => a.d - b.d)[0];
  return (
    <>
      <h3>Panggil tim</h3>
      <div className="list" style={{ marginTop: 12 }}>
        <Press className="row" onClick={async () => { await sendPing(gid, 'ping'); sfx('ping'); toast('Semua anggota dipanggil', 'ok'); close(); }}>
          <div className="row-ico" style={{ background: 'var(--cyan-soft)', color: 'var(--cyan)' }}><Bell size={18} /></div>
          <div className="grow"><div className="t1">Panggil semua</div><div className="t2">Bunyi + getar di HP semua anggota</div></div></Press>
        <Press className="row" onClick={async () => { await sendMsg(gid, 'rollcall'); sfx('ping'); close(); }}>
          <div className="row-ico" style={{ background: 'var(--green-soft)', color: 'var(--green)' }}><ShieldCheck size={18} /></div>
          <div className="grow"><div className="t1">Absen: semua aman?</div><div className="t2">Tiap anggota jawab Aman / Butuh bantuan</div></div></Press>
        <Press className="row" onClick={async () => {
          if (!myLoc) { sfx('error'); toast('Nunggu GPS dulu ya', 'err'); return; }
          const place = nearest && nearest.d < nearest.p.r + 30 ? nearest.p.name : null;
          await sendMsg(gid, 'checkin', { lat: myLoc.lat, lng: myLoc.lng, acc: myLoc.acc, place }); sfx('sent'); close();
        }}>
          <div className="row-ico" style={{ background: 'var(--primary-soft)', color: 'var(--primary)' }}><MapPin size={18} /></div>
          <div className="grow"><div className="t1">Check-in di sini</div><div className="t2">{myLoc ? `Kirim lokasi kamu sekarang (±${Math.round(myLoc.acc)} m)` : 'Nunggu GPS…'}</div></div></Press>
        <Press className="row" onClick={() => { close(); setTimeout(() => openSheet(PollSheet, { gid }), 300); }}>
          <div className="row-ico" style={{ background: 'var(--primary-soft)', color: 'var(--primary)' }}>📊</div>
          <div className="grow"><div className="t1">Bikin voting</div><div className="t2">Tanya tim, semua tinggal pilih</div></div></Press>
        <Press className="row" onClick={() => { close(); setTimeout(() => openSheet(EventSheet, { gid }), 300); }}>
          <div className="row-ico" style={{ background: 'var(--primary-soft)', color: 'var(--primary)' }}>📅</div>
          <div className="grow"><div className="t1">Bikin agenda</div><div className="t2">Ngumpul jam berapa, di mana. Ada pengingat 15 menit sebelumnya</div></div></Press>
      </div>
    </>
  );
}

function PollSheet({ gid, close }) {
  const [q, setQ] = useState('');
  const [opts, setOpts] = useState(['', '']);
  const ok = q.trim() && opts.filter(o => o.trim()).length >= 2;
  return (
    <>
      <h3>Bikin voting</h3>
      <div className="sheet-body" style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 10 }}>
        <input className="input" placeholder="Pertanyaan, misal: Makan di mana?" value={q} maxLength={80} onChange={e => setQ(e.target.value)} />
        {opts.map((o, i) => <input key={i} className="input" placeholder={`Pilihan ${i + 1}`} value={o} maxLength={40} onChange={e => setOpts(a => a.map((x, j) => (j === i ? e.target.value : x)))} />)}
        {opts.length < 5 && <button className="btn ghost sm" onClick={() => setOpts(a => [...a, ''])}><Plus size={15} /> Tambah pilihan</button>}
        <button className="btn primary block" disabled={!ok} onClick={async () => { await sendMsg(gid, 'poll', { q: q.trim(), opts: opts.map(o => o.trim()).filter(Boolean) }); sfx('sent'); close(); }}>Kirim voting</button>
      </div>
    </>
  );
}

function EventSheet({ gid, close }) {
  const [title, setTitle] = useState('');
  const [place, setPlace] = useState('');
  const d0 = new Date(Date.now() + 3600000); d0.setMinutes(0, 0, 0);
  const pad = n => String(n).padStart(2, '0');
  const [when, setWhen] = useState(`${d0.getFullYear()}-${pad(d0.getMonth() + 1)}-${pad(d0.getDate())}T${pad(d0.getHours())}:00`);
  return (
    <>
      <h3>Bikin agenda</h3>
      <div className="sheet-body" style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 10 }}>
        <input className="input" placeholder="Acara, misal: Futsal bareng" value={title} maxLength={60} onChange={e => setTitle(e.target.value)} />
        <input className="input" type="datetime-local" value={when} onChange={e => setWhen(e.target.value)} />
        <input className="input" placeholder="Tempat (opsional)" value={place} maxLength={60} onChange={e => setPlace(e.target.value)} />
        <button className="btn primary block" disabled={!title.trim() || !when} onClick={async () => { await sendMsg(gid, 'event', { title: title.trim(), at: new Date(when).getTime(), place: place.trim() || undefined }); sfx('sent'); close(); }}>Kirim agenda</button>
      </div>
    </>
  );
}

function SearchSheet({ gid, close }) {
  const msgs = useStore(s => s.messages[gid] || EMPTY_A);
  const [q, setQ] = useState('');
  const [starOnly, setStarOnly] = useState(false);
  const ql = q.trim().toLowerCase();
  const hits = msgs.filter(m => (!starOnly || m.starred) && (!ql || [m.text, m.caption, m.name, m.title, m.q, m.place].filter(Boolean).join(' ').toLowerCase().includes(ql))).slice(-60).reverse();
  return (
    <>
      <h3>Cari pesan</h3>
      <div style={{ display: 'flex', gap: 8, margin: '10px 0' }}>
        <input className="input" autoFocus placeholder="Ketik kata…" value={q} onChange={e => setQ(e.target.value)} />
        <button className={`btn ${starOnly ? 'primary' : 'secondary'}`} style={{ width: 52, padding: 0 }} onClick={() => setStarOnly(v => !v)} aria-label="Berbintang">⭐</button>
      </div>
      <div className="sheet-body">
        {hits.length ? <div className="list">{hits.map(m => (
          <Press key={m.id} className="row" onClick={() => { close(); setTimeout(() => { const el = document.getElementById('m-' + m.id); el?.scrollIntoView({ behavior: 'smooth', block: 'center' }); el?.classList.add('hl'); setTimeout(() => el?.classList.remove('hl'), 1600); }, 350); }}>
            <Avatar name={m.name} color={m.color} emoji={m.emoji} size={34} />
            <div className="grow"><div className="t1" style={{ fontSize: 14 }}>{m.starred ? '⭐ ' : ''}{m.mine ? 'Kamu' : m.name}</div><div className="t2">{msgLabel(m)}</div></div>
            <span className="muted" style={{ fontSize: 11 }}>{new Date(m.ts).toLocaleString('id-ID', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>
          </Press>
        ))}</div> : <p className="muted" style={{ fontSize: 13.5 }}>{starOnly ? 'Belum ada pesan berbintang. Tahan lama pesan → Bintangin.' : 'Nggak ketemu.'}</p>}
        <div style={{ height: 8 }} />
      </div>
    </>
  );
}

function RadioTab({ gid }) {
  const msgs = useStore(s => s.messages[gid] || EMPTY_A);
  const tx = useStore(s => s.tx);
  const rx = useStore(s => s.rx?.gid === gid ? s.rx : null);
  const g = useStore(s => s.groups[gid]);
  const simple = useStore(s => s.settings.simple);
  const scroller = useRef(null);
  useEffect(() => { const el = scroller.current; if (el) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' }); }, [msgs.length]);
  useEffect(() => () => releaseMicSoon(15000), []);
  const unheard = msgs.filter(m => m.type === 'voice' && !m.mine && !m.heard);
  return (
    <div className="radio-layout">
      <div className="radio-main">
        {unheard.length > 1 && !rx && (
          <button className="unheard-pill" onClick={() => { tapFx(); player.queueUnheard(unheard.map(m => ({ id: m.id, gid, from: m.from, name: m.name, color: m.color, dur: m.dur }))); }}><Play size={14} fill="currentColor" /> Putar {unheard.length} pesan baru</button>
        )}
        <div className="scroll" ref={scroller}>
          {msgs.length ? <FeedList gid={gid} msgs={msgs} /> : (
            <Empty art={<motion.div animate={{ y: [0, -6, 0] }} transition={{ repeat: Infinity, duration: 3 }}><RadioArt size={140} /></motion.div>}
              title="Channel masih sepi" text={`Tahan tombol oranye di bawah dan sapa tim ${g?.name || ''}. Atau tap status cepet.`}
              action={<button className="btn secondary sm" onClick={() => { tapFx(); openInvite(gid); }}><UserPlus size={16} /> Undang teman</button>} />
          )}
        </div>
        {!simple && <Composer gid={gid} />}
      </div>
      <div className="deck">
        <div className="deck-row" style={{ alignItems: 'flex-end' }}>
          <Press className="deck-side" aria-label="Panggil" onClick={() => openSheet(CallSheet, { gid })}><Bell size={22} /></Press>
          <PTT gid={gid} />
          <Press className="deck-side sos" aria-label="SOS" onClick={() => set({ sosLocal: { gid } })}><Siren size={22} /></Press>
        </div>
        <div className="leds">
          <span className={`led ${tx ? 'tx' : ''}`}><i />TX</span>
          <span className={`led ${rx ? 'rx' : ''}`}><i />RX</span>
          <span className="led">{frequency(gid)}</span>
          <VoiceFxChip />
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- members helpers
function usePeople(gid) {
  const members = useStore(s => s.members[gid] || EMPTY);
  const rx = useStore(s => s.rx);
  useStore(s => s.pres);
  const meUid = S().profile.uid;
  return useMemo(() => Object.values(members).map(card => ({
    key: gid + card.uid, gid, uid: card.uid, card, me: card.uid === meUid,
    online: isOnline(card.uid, card), talking: rx?.uid === card.uid
  })).sort((a, b) => (b.me - a.me) || (b.online - a.online) || a.card.name.localeCompare(b.card.name)), [members, rx, gid]);
}

function MapTab({ gid }) {
  const people = usePeople(gid).filter(p => !p.me);
  const share = useStore(s => s.settings.shareLocation);
  const locStatus = useStore(s => s.locStatus);
  const myLoc = useStore(s => s.myLoc);
  const [fitKey, setFitKey] = useState(0);
  const withLoc = people.filter(p => p.card.loc);
  const conn = useStore(s => s.conn);
  const g = useStore(s => s.groups[gid]);
  const [measure, setMeasure] = useState(false);
  const [saving, setSaving] = useState(null);
  const mapRef = useRef(null);
  return (
    <div style={{ flex: 1, position: 'relative', display: 'flex', flexDirection: 'column' }}>
      <MapView people={people} fitKey={fitKey} onSelect={p => openSheet(MemberSheet, { gid, uid: p.uid })} onMap={m => { mapRef.current = m; }} measure={measure}
        places={g?.places || []} meet={g?.meet || null} onLongPress={at => { buzz('medium'); openSheet(MapPointSheet, { gid, at }); }} />
      {myLoc && <div className="acc-pill"><span style={{ width: 8, height: 8, borderRadius: 4, background: myLoc.acc < 10 ? 'var(--green)' : myLoc.acc < 30 ? 'var(--yellow)' : 'var(--danger)' }} /> GPS ±{Math.round(myLoc.acc)} m</div>}
      <div className="map-panel">
        <div className="map-actions">
          <Press className="chip" onClick={async () => { if (!myLoc) { toast('Nunggu GPS dulu', 'err'); return; } const near = (g?.places || []).find(p => distM(myLoc, p) < p.r + 30); await sendMsg(gid, 'checkin', { lat: myLoc.lat, lng: myLoc.lng, acc: myLoc.acc, place: near?.name || null }); sfx('sent'); toast('Check-in terkirim', 'ok'); }}><MapPin size={15} /> Check-in</Press>
          <Press className="chip" onClick={() => openSheet(PlacesSheet, { gid })}>📍 Tempat{g?.places?.length ? ` (${g.places.length})` : ''}</Press>
          {g?.meet ? <Press className="chip" onClick={async () => { await setMeet(gid, null); sfx('cancel'); }}>🚩 Hapus titik kumpul</Press>
            : <Press className="chip" onClick={() => { if (myLoc) openSheet(MapPointSheet, { gid, at: { lat: myLoc.lat, lng: myLoc.lng } }); else toast('Tahan lama di peta buat pilih titik', 'info'); }}>🚩 Titik kumpul</Press>}
          <Press className="chip" onClick={() => { if (myLoc) shareText(shareLocationText(S().profile.name, myLoc), 'Lokasi'); }}><Send size={15} /> Bagikan lokasiku</Press>
          <Press className={`chip ${measure ? 'on' : ''}`} onClick={() => setMeasure(v => !v)}>📏 {measure ? 'Selesai ukur' : 'Ukur jarak'}</Press>
          <Press className="chip" onClick={() => openSheet(SafeTimerSheet, { gid })}>⏱️ Timer aman</Press>
          <Press className="chip" onClick={async () => {
            const map = mapRef.current; if (!map) return;
            const z = map.getZoom(); if (z < 13) { toast('Zoom in dulu ke area yang mau disimpan', 'info'); return; }
            toast('Nyimpen peta area ini…', 'info', 2000);
            try { const r = await saveArea(map.getBounds(), TILES.dark, p => setSaving(Math.round(p * 100))); setSaving(null); sfx('success'); toast(`Peta offline kesimpen (${r.tiles} kotak). Bisa dibuka tanpa internet`, 'ok', 4000); }
            catch { setSaving(null); toast('Gagal nyimpen peta', 'err'); }
          }}>💾 {saving != null ? `Nyimpen ${saving}%` : 'Simpan peta offline'}</Press>
        </div>
        {conn !== 'online' && (
          <div className="card" style={{ padding: 12, marginBottom: 10, display: 'flex', gap: 10, alignItems: 'center', boxShadow: 'var(--shadow-sm)' }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontWeight: 700, fontSize: 13.5 }}>Nggak ada internet</div>
              <div className="muted" style={{ fontSize: 12 }}>{myLoc ? `Kamu di ${fmtCoord(myLoc.lat, myLoc.lng)} · jejak tetap kecatat` : 'GPS tetap jalan, jejak kamu kecatat'}</div>
            </div>
            <button className="btn primary sm" onClick={() => { tapFx(); openSheet(SmsLocationSheet, { gid }); }}><Send size={15} /> SMS lokasi</button>
          </div>
        )}
        {(!share || locStatus === 'denied') && (
          <div className="card" style={{ padding: 12, marginBottom: 10, display: 'flex', gap: 10, alignItems: 'center', fontSize: 13.5 }}>
            <MapPinOff size={18} color="var(--danger)" /><span style={{ flex: 1 }}>{!share ? 'Lokasi kamu lagi disembunyikan (mode hantu).' : 'Izin lokasi belum dikasih.'}</span>
          </div>
        )}
        <div style={{ display: 'flex', gap: 8, overflowX: 'auto', paddingBottom: 2 }}>
          {people.length ? people.map(p => (
            <Press key={p.key} className="card" style={{ padding: '8px 12px 8px 8px', display: 'flex', gap: 9, alignItems: 'center', flexShrink: 0, boxShadow: 'var(--shadow-sm)' }} onClick={() => openSheet(MemberSheet, { gid, uid: p.uid })}>
              <Avatar name={p.card.name} color={p.card.color} size={34} online={p.online} />
              <div style={{ textAlign: 'left' }}>
                <div style={{ fontWeight: 650, fontSize: 13.5 }}>{p.card.name}</div>
                <div className="muted" style={{ fontSize: 11.5 }}>{moveLabel(p.card.loc) ? moveLabel(p.card.loc).i + ' ' : ''}{p.card.room?.name ? `${p.card.room.name} · ` : ''}{p.card.loc ? (myLoc ? fmtDist(distM(myLoc, p.card.loc)) : `±${Math.round(p.card.loc.acc)} m`) : 'tanpa lokasi'}</div>
              </div>
            </Press>
          )) : (
            <div className="card" style={{ padding: 14, display: 'flex', gap: 10, alignItems: 'center', width: '100%' }}>
              <Users size={18} className="muted" /><span style={{ flex: 1, fontSize: 13.5 }} className="muted">Belum ada anggota lain. Undang dulu ya.</span>
              <button className="btn primary sm" onClick={() => { tapFx(); openInvite(gid); }}>Undang</button>
            </div>
          )}
        </div>
        {withLoc.length === 0 && people.length > 0 && <div className="muted" style={{ fontSize: 12, marginTop: 6, textAlign: 'center' }}>Anggota belum bagiin lokasi</div>}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- floor plans
function RoomPickSheet({ close }) {
  const plans = useShallow2(s => Object.values(s.plans));
  const myRoom = useStore(s => s.myRoom);
  const pick = (r, p) => { sfx('confirm'); set({ myRoom: { ...S().myRoom, mode: 'manual', manual: { planId: p.id, roomId: r.id, name: r.name, type: r.type, conf: 1, ts: Date.now() } } }); close(); };
  return (
    <>
      <h3>Kamu lagi di mana?</h3>
      <p className="muted" style={{ fontSize: 13.5, marginBottom: 12 }}>Pilih otomatis (pakai sinyal Wi-Fi) atau atur sendiri.</p>
      <div className="sheet-body">
        <Press className="row card" style={{ marginBottom: 10, borderColor: myRoom.mode === 'auto' ? 'var(--primary)' : undefined }} onClick={() => { set({ myRoom: { ...S().myRoom, mode: 'auto', manual: null } }); sfx('confirm'); close(); }}>
          <div className="row-ico" style={{ background: 'var(--primary-soft)', color: 'var(--primary)' }}><Wand2 size={18} /></div>
          <div className="grow"><div className="t1">Otomatis</div><div className="t2">{wifiAvailable() ? 'Deteksi dari sinyal Wi-Fi tiap 30 detik' : 'Cuma jalan di HP Android'}</div></div>
          {myRoom.mode === 'auto' && <Check size={18} color="var(--primary)" />}
        </Press>
        {plans.map(p => (
          <div key={p.id}>
            <div className="section-title">{p.name}</div>
            <div className="list">
              {p.rooms.map(r => (
                <Press key={r.id} className="row" onClick={() => pick(r, p)}>
                  <RoomIcon type={r.type} size={20} />
                  <div className="grow"><div className="t1">{r.name}</div></div>
                  {myRoom.mode === 'manual' && myRoom.manual?.roomId === r.id && <Check size={18} color="var(--primary)" />}
                </Press>
              ))}
            </div>
          </div>
        ))}
        <div style={{ height: 10 }} />
      </div>
    </>
  );
}

async function teachRoom(plan, room) {
  try {
    const smp = await teachCurrent();
    await addRoomSamples(plan.id, room.id, [smp]);
  } catch (e) {
    if (wifiAvailable()) { sfx('error'); toast('Wi-Fi nggak kebaca. Nyalain Wi-Fi & Lokasi ya', 'err', 3200); return false; }
  }
  resetHistory();
  const pick = { planId: plan.id, roomId: room.id, name: room.name, type: room.type, conf: 1, ts: Date.now() };
  // without Wi-Fi scanning (iPhone / browser) the choice stays until changed
  if (!wifiAvailable()) set({ myRoom: { ...S().myRoom, mode: 'manual', manual: pick, guess: null } });
  else set({ myRoom: { ...S().myRoom, detected: pick, guess: null } });
  sfx('success'); buzz('success');
  return true;
}

function TeachSheet({ plan, close, title = 'Kamu lagi di ruangan mana?' }) {
  const [busy, setBusy] = useState(null);
  return (
    <>
      <h3>{title}</h3>
      <p className="muted" style={{ fontSize: 14, marginBottom: 14 }}>Tap ruangan tempat kamu berdiri sekarang. Sinyal bakal inget dan makin pinter nebak.</p>
      <div className="sheet-body">
        <div className="room-tiles">
          {plan.rooms.map(r => {
            const t = ROOM_TYPES[r.type] || ROOM_TYPES.lain;
            return (
              <Press key={r.id} className="room-tile" style={{ '--c': t.color }} onClick={async () => {
                setBusy(r.id);
                const ok = await teachRoom(plan, r);
                setBusy(null);
                if (ok) { toast(`Oke, kamu di ${r.name}. Sinyal makin pinter!`, 'ok'); close(); }
              }}>
                {busy === r.id ? <Loader2 size={28} className="spin" /> : <RoomIcon type={r.type} size={30} />}
                <span>{r.name}</span>
              </Press>
            );
          })}
        </div>
        <div style={{ height: 12 }} />
      </div>
    </>
  );
}

function HereCard({ plan }) {
  const myRoomState = useStore(s => s.myRoom);
  const roomDetect = useStore(s => s.settings.roomDetect);
  const myRoom = myCurrentRoom();
  const inPlan = myRoom && myRoom.planId === plan.id ? plan.rooms.find(r => r.id === myRoom.roomId) : null;
  const guess = myRoomState.guess && myRoomState.guess.planId === plan.id ? plan.rooms.find(r => r.id === myRoomState.guess.roomId) : null;
  if (!roomDetect) return <div className="here-card"><div className="muted" style={{ fontSize: 13.5 }}>Deteksi ruangan lagi mati (Profil → Deteksi ruangan).</div></div>;
  if (!plan.rooms.length) return null;
  if (inPlan || guess) {
    const r = inPlan || guess;
    return (
      <div className="here-card">
        <div className="here-row">
          <div className="row-ico" style={{ background: 'var(--primary-soft)' }}><RoomIcon type={r.type} size={20} /></div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="muted" style={{ fontSize: 11.5, fontWeight: 700 }}>{inPlan ? (myRoomState.mode === 'manual' ? 'KAMU DI (MANUAL)' : 'KAMU DI') : 'MUNGKIN KAMU DI'}</div>
            <div style={{ fontWeight: 700, fontSize: 16 }}>{r.name}{guess && !inPlan ? '?' : ''}</div>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button className="btn secondary sm" style={{ flex: 1, height: 44 }} onClick={async () => { tapFx(); if (await teachRoom(plan, r)) toast('Sip, makasih!', 'ok'); }}><Check size={17} /> Bener</button>
          <button className="btn secondary sm" style={{ flex: 1, height: 44 }} onClick={() => { tapFx(); openSheet(TeachSheet, { plan, title: 'Terus kamu di mana?' }); }}><X size={17} /> Bukan</button>
        </div>
      </div>
    );
  }
  return (
    <div className="here-card">
      <div style={{ fontWeight: 700, fontSize: 15 }}>Kamu lagi di ruangan mana?</div>
      <div className="here-chips">
        {plan.rooms.slice(0, 8).map(r => (
          <Press key={r.id} className="chip" onClick={async () => { if (await teachRoom(plan, r)) toast(`Oke, kamu di ${r.name}`, 'ok'); }}><RoomIcon type={r.type} size={16} /> {r.name}</Press>
        ))}
      </div>
    </div>
  );
}

function PlanTab({ gid }) {
  const plans = useShallow2(s => Object.values(s.plans).filter(p => p.gid === gid).sort((a, b) => a.name.localeCompare(b.name)));
  const people = usePeople(gid);
  const [pid, setPid] = useState(null);
  const plan = plans.find(p => p.id === pid) || plans[0];
  const wizard = (planId) => { tapFx(); nav.push('wizard', { gid, planId }); };
  if (!plan || !plan.rooms.length) return (
    <div className="scroll">
      <Empty art={<HouseArt size={170} />} title="Daftarin ruangan rumahmu"
        text="Nggak perlu gambar. Pilih ruangan, jalan dari pojok ke pojok, Sinyal ngukur sendiri dan inget sinyal Wi-Fi-nya. Habis itu tim bisa lihat kamu lagi di ruangan mana."
        action={<div style={{ display: 'flex', flexDirection: 'column', gap: 10, width: '100%', maxWidth: 320 }}>
          <button className="btn primary block wiz-big" onClick={() => wizard(plan?.id)}><Footprints size={20} /> Daftarin ruangan</button>
          <button className="btn ghost block" onClick={() => { tapFx(); nav.push('plan', { planId: plan?.id || randId(6), gid }); }}><Pencil size={16} /> Atau gambar denah manual</button>
        </div>} />
    </div>
  );
  const ppl = people.map(p => ({ uid: p.uid, name: p.card.name, color: p.card.color, online: p.online, talking: p.talking, roomId: p.card.room?.planId === plan.id ? p.card.room.roomId : null }));
  const inside = ppl.filter(p => p.roomId);
  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
      <div className="plan-toolbar">
        {plans.map(p => <Press key={p.id} className={`chip ${p.id === plan.id ? 'on' : ''}`} onClick={() => setPid(p.id)}>{p.name}</Press>)}
        <Press className="chip" onClick={() => wizard(plan.id)}><Plus size={15} /> Ruangan</Press>
        <Press className="chip" onClick={() => nav.push('plan', { planId: plan.id, gid })}><Pencil size={14} /> Atur denah</Press>
      </div>
      <div className="plan-layout">
        <PlanCanvas plan={plan} people={ppl} onSelect={() => {}} />
        <div className="plan-info">
          <HereCard plan={plan} />
          <div className="muted" style={{ fontSize: 12.5 }}>
            {inside.length ? inside.map(p => `${p.name} di ${plan.rooms.find(r => r.id === p.roomId)?.name}`).join(' · ') : 'Belum ada yang kedeteksi di denah ini.'}
          </div>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- members
function MembersTab({ gid }) {
  const people = usePeople(gid);
  const g = useStore(s => s.groups[gid]);
  const myLoc = useStore(s => s.myLoc);
  const isAdmin = g?.createdBy === S().profile.uid;
  async function leave() {
    if (!(await confirmDialog({ title: `Keluar dari ${g.name}?`, text: 'Kamu nggak bakal denger pesan dan lihat lokasi anggota lagi. Bisa gabung lagi pakai kode.', ok: 'Keluar', danger: true }))) return;
    nav.pop();
    await leaveGroup(gid);
    toast(`Kamu keluar dari ${g.name}`);
  }
  function rename() {
    openSheet(({ close }) => {
      const [name, setName] = useState(g.name);
      const [emoji, setEmoji] = useState(g.emoji || '');
      const [desc, setDesc] = useState(g.desc || '');
      return (<>
        <h3>Edit grup</h3>
        <div className="sheet-body" style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 10 }}>
          <input className="input" autoFocus value={name} maxLength={28} onChange={e => setName(e.target.value)} />
          <div className="chip-row">{['', '👨‍👩‍👧‍👦', '⚽', '🏕️', '🎮', '🏫', '💼', '🏍️', '🎉', '🙏', '🔥', '🌙'].map(e => <Press key={e || 'none'} className={`chip ${emoji === e ? 'on' : ''}`} style={{ height: 40, fontSize: 20 }} onClick={() => setEmoji(e)}>{e || 'Tanpa'}</Press>)}</div>
          <textarea className="input" rows={3} style={{ height: 'auto', padding: 12, resize: 'none' }} placeholder="Deskripsi / aturan grup (opsional)" value={desc} maxLength={200} onChange={e => setDesc(e.target.value)} />
          <button className="btn primary block" disabled={name.trim().length < 2} onClick={async () => { await renameGroup(gid, name.trim(), g.color, { emoji: emoji || null, desc: desc.trim() || null }); sfx('success'); close(); }}>Simpan</button>
        </div>
      </>);
    });
  }
  function stats() {
    const msgs = S().messages[gid] || [];
    const week = msgs.filter(m => Date.now() - m.ts < 7 * 864e5 && !m.local);
    const by = {};
    week.forEach(m => { const r = by[m.from] ||= { name: m.mine ? 'Kamu' : m.name, n: 0, voice: 0 }; r.n++; if (m.type === 'voice') r.voice += m.dur || 0; });
    const hours = Array(24).fill(0); week.forEach(m => hours[new Date(m.ts).getHours()]++);
    const peak = hours.indexOf(Math.max(...hours));
    const rows = Object.values(by).sort((a, b) => b.n - a.n);
    openSheet(() => (<>
      <h3>📊 Statistik 7 hari</h3>
      <div className="stat-grid" style={{ margin: '12px 0' }}>
        <div className="stat"><b>{week.length}</b><span>Pesan</span></div>
        <div className="stat"><b>{Math.round(rows.reduce((s, r) => s + r.voice, 0) / 60)}</b><span>Menit suara</span></div>
        <div className="stat"><b>{week.length ? `${String(peak).padStart(2, '0')}.00` : '–'}</b><span>Paling rame</span></div>
      </div>
      <div className="list">{rows.map((r, i) => <div className="row" key={r.name + i}><b className="mono" style={{ width: 22 }}>{i === 0 ? '🏆' : i + 1}</b><div className="grow"><div className="t1">{r.name}</div><div className="t2">{r.n} pesan · {Math.round(r.voice)} dtk suara</div></div></div>)}</div>
    </>));
  }
  function exportChat() {
    const msgs = S().messages[gid] || [];
    const txt = `Chat ${g.name} (Sinyal)\n\n` + msgs.map(m => `[${new Date(m.ts).toLocaleString('id-ID')}] ${m.mine ? 'Kamu' : m.name}: ${msgLabel(m)}`).join('\n');
    if (Capacitor.isNativePlatform()) shareText(txt, `Chat ${g.name}`);
    else { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([txt], { type: 'text/plain' })); a.download = `chat-${g.name.replace(/[^\w]+/g, '-')}.txt`; a.click(); }
    sfx('success');
  }
  return (
    <div className="scroll">
      <div className="pad" style={{ paddingBottom: 'calc(var(--bottom) + 24px)' }}>
        <div className="card" style={{ padding: 14, display: 'flex', gap: 14, alignItems: 'center', marginTop: 8 }}>
          <LcdBadge gid={gid} color={g.color} size={58} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <b style={{ fontFamily: 'var(--display)', fontSize: 17 }}>{g.emoji ? g.emoji + ' ' : ''}{g.name}</b>
            {g.desc && <div style={{ fontSize: 13, marginTop: 2 }}>{g.desc}</div>}
            <div className="mono muted" style={{ fontSize: 11.5 }}>CH {String(channelNumber(gid)).padStart(2, '0')} · {frequency(gid)} MHz</div>
            <div className="muted" style={{ fontSize: 12, marginTop: 3, display: 'flex', alignItems: 'center', gap: 4 }}><Lock size={11} /> AES-256 end-to-end</div>
          </div>
        </div>
        <button className="btn primary block" style={{ marginTop: 12 }} onClick={() => { tapFx(); openInvite(gid); }}><UserPlus size={18} /> Undang anggota</button>
        <div className="section-title">{people.length} anggota · {people.filter(p => p.online).length} online</div>
        <div className="list">
          {people.map(p => {
            const d = !p.me && p.card.loc && myLoc ? distM(myLoc, p.card.loc) : null;
            return (
              <Press key={p.key} className="row" onClick={() => openSheet(MemberSheet, { gid, uid: p.uid })}>
                <Avatar name={p.card.name} color={p.card.color} size={44} online={p.online} />
                <div className="grow">
                  <div className="t1">{p.card.name}{p.me ? ' (kamu)' : ''}{p.card.uid === g.createdBy ? <span className="muted" style={{ fontSize: 11.5, fontWeight: 600 }}> · admin</span> : null}</div>
                  <div className="t2">
                    {p.talking ? <span style={{ color: 'var(--green)', fontWeight: 650 }}>lagi ngomong…</span> : p.online ? <span style={{ color: 'var(--green)' }}>online</span> : timeAgo(p.card.ts)}
                    {p.card.status && <><span>·</span>💬 {p.card.status}</>}
                    {p.card.room?.name && <><span>·</span><DoorOpen size={12} />{p.card.room.name}</>}
                    {d != null && <><span>·</span>{fmtDist(d)}</>}
                  </div>
                </div>
                {p.card.bat && <span className="muted" style={{ fontSize: 12, display: 'flex', alignItems: 'center', gap: 3 }}>{p.card.bat.charging ? <BatteryCharging size={15} color="var(--green)" /> : <BatteryMedium size={15} color={p.card.bat.level < 20 ? 'var(--danger)' : undefined} />}{p.card.bat.level}%</span>}
              </Press>
            );
          })}
        </div>
        <div className="section-title">Pengaturan grup</div>
        <div className="list">
          <div className="row"><div className="row-ico" style={{ background: 'var(--surface2)' }}>🔕</div><div className="grow"><div className="t1">Bisukan grup</div><div className="t2">Nggak bunyi & nggak auto-putar (SOS tetap bunyi)</div></div><Toggle on={!!g.muted} onChange={v => patchGroup(gid, { muted: v })} /></div>
          <div className="row"><div className="row-ico" style={{ background: 'var(--surface2)' }}>📌</div><div className="grow"><div className="t1">Pin di atas</div><div className="t2">Grup ini selalu paling atas</div></div><Toggle on={!!g.pinned} onChange={v => patchGroup(gid, { pinned: v })} /></div>
          <Press className="row" onClick={stats}><div className="row-ico" style={{ background: 'var(--surface2)' }}>📊</div><div className="grow"><div className="t1">Statistik grup</div><div className="t2">Siapa paling aktif minggu ini</div></div></Press>
          <Press className="row" onClick={exportChat}><div className="row-ico" style={{ background: 'var(--surface2)' }}>📤</div><div className="grow"><div className="t1">Ekspor chat</div><div className="t2">Simpan riwayat jadi file teks</div></div></Press>
          {isAdmin && <Press className="row" onClick={rename}><div className="row-ico" style={{ background: 'var(--surface2)' }}><Pencil size={17} /></div><div className="grow"><div className="t1">Edit grup</div><div className="t2">Nama, emoji, deskripsi</div></div></Press>}
          <Press className="row" onClick={leave}><div className="row-ico" style={{ background: 'var(--danger-soft)', color: 'var(--danger)' }}><LogOut size={17} /></div><div className="grow"><div className="t1" style={{ color: 'var(--danger)' }}>Keluar dari grup</div></div></Press>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- screen
export default function Channel({ gid, tab: initialTab }) {
  const g = useStore(s => s.groups[gid]);
  const [tab, setTab] = useState(initialTab || 'radio');
  const simple = useStore(s => s.settings.simple);
  const gameLive = useGame(s => !!s.games[gid] && s.games[gid].phase !== 'end');
  const people = usePeople(gid);
  useEffect(() => { setActiveGroup(gid); return () => setActiveGroup(null); }, [gid]);
  useEffect(() => { if (g) setActiveGroup(gid); }, [g?.unread]);
  if (!g) return <div className="screen" />;
  const online = people.filter(p => p.online).length;
  return (
    <>
      <div className="header">
        <button className="icon-btn" onClick={() => { sfx('back'); nav.pop(); }}><ArrowLeft size={20} /></button>
        <LcdBadge gid={gid} color={g.color} size={42} />
        <div className="title">
          <h2>{g.emoji ? g.emoji + ' ' : ''}{g.name}</h2>
          <div className="sub"><span style={{ color: online > 1 ? 'var(--green)' : undefined }}>{online}/{people.length} online</span><span>·</span><Conn /></div>
        </div>
        <button className="icon-btn" onClick={() => { tapFx(); openSheet(SearchSheet, { gid }); }} aria-label="Cari"><Search size={19} /></button>
        <button className="icon-btn" onClick={() => { tapFx(); openInvite(gid); }} aria-label="Undang"><UserPlus size={20} /></button>
      </div>
      <div className="pad" style={{ paddingBottom: 8 }}>
        <Seg value={tab} onChange={setTab} items={[
          { id: 'radio', label: 'Radio', icon: <RadioIcon size={15} /> },
          { id: 'peta', label: 'Peta', icon: <MapIcon size={15} /> },
          ...(simple ? [] : [{ id: 'denah', label: 'Denah', icon: <LayoutGrid size={15} /> }]),
          { id: 'main', label: 'Main', icon: <span style={{ fontSize: 14 }}>🎮</span>, badge: gameLive && tab !== 'main' ? '!' : null },
          { id: 'anggota', label: 'Tim', icon: <Users size={15} /> }
        ]} />
      </div>
      <ConnBanner />
      {g.unknown && <div className="card" style={{ margin: '0 16px 8px', padding: '10px 12px', fontSize: 13 }} >Kamu udah gabung. Nama grup & anggota muncul pas ada anggota lain yang online.</div>}
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0, position: 'relative' }}>
        {tab === 'radio' && <RadioTab gid={gid} />}
        {tab === 'peta' && <MapTab gid={gid} />}
        {tab === 'denah' && <PlanTab gid={gid} />}
        {tab === 'anggota' && <MembersTab gid={gid} />}
        {tab === 'main' && <GameTab gid={gid} />}
      </div>
    </>
  );
}
