import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Play, Pause, Bell, Siren, MapPin, Lock, CheckCheck, Clock3, BatteryLow, Flag, Navigation, ShieldCheck, ShieldAlert, Send, Keyboard, Ear, Copy, Trash2, Phone, LogIn, LogOut, X } from 'lucide-react';
import { useStore, S, set, setSetting, toast, EMPTY } from '../store.js';
import { Avatar, Press, openSheet } from './ui.jsx';
import { player, fmtDur } from '../lib/voice.js';
import { sendMsg, reactMsg, unsendMsg, sendPhoto, compose } from '../service.js';
import { voiceStore } from '../lib/voice.js';
import { patchMessage } from '../store.js';
import { Camera, Smile, AtSign, Reply, Star, BarChart3, CalendarDays, Image as ImageIco, Wand2 } from 'lucide-react';
import { create } from 'zustand';

// per-channel composer state (reply target)
export const useCompose = create(() => ({ reply: {} }));
export function setReply(gid, m) {
  const r = m ? { id: m.id, name: m.name, text: (m.text || (m.type === 'voice' ? '🎙️ Pesan suara' : m.type === 'photo' ? '📷 Foto' : m.emoji || '')).slice(0, 60) } : null;
  useCompose.setState(s => ({ reply: { ...s.reply, [gid]: r } }));
  if (r) compose.reply[gid] = r; else delete compose.reply[gid];
}
import { tapFx, sfx, buzz } from '../lib/sfx.js';
import { copyText, openExternal } from '../lib/device.js';
import { mapsLink, fmtCoord } from '../lib/location.js';

export const QUICK = [
  { t: 'OTW', i: '🚶' }, { t: 'Udah sampe', i: '📍' }, { t: 'Tunggu bentar', i: '⏳' },
  { t: 'Aman', i: '👍' }, { t: 'Telepon aku', i: '📞' }, { t: 'Lagi sibuk', i: '🔕' }, { t: 'Pulang', i: '🏠' }, { t: 'Makan yuk', i: '🍚' }
];
const REACTS = ['👍', '❤️', '😂', '😮', '🙏', '✅'];
const hhmm = ts => new Date(ts).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });

function useLongPress(fn) {
  const t = useRef(null);
  const start = e => { const x = e.clientX, y = e.clientY; t.current = { tm: setTimeout(() => { buzz('medium'); fn(); }, 480), x, y }; };
  const clear = () => { if (t.current) clearTimeout(t.current.tm); t.current = null; };
  const move = e => { if (t.current && Math.hypot(e.clientX - t.current.x, e.clientY - t.current.y) > 10) clear(); };
  return { onPointerDown: start, onPointerUp: clear, onPointerLeave: clear, onPointerMove: move, onContextMenu: e => { e.preventDefault(); clear(); buzz('medium'); fn(); } };
}

function MsgActions({ gid, m, close }) {
  return (
    <>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6, margin: '4px 0 14px' }}>
        {REACTS.map(e => (
          <Press key={e} className="react-btn" onClick={() => { reactMsg(gid, m.id, m.reacts?.[S().profile.uid] === e ? null : e); sfx('confirm'); close(); }}>{e}</Press>
        ))}
      </div>
      <div className="list">
        {!m.local && <Press className="row" onClick={() => { setReply(gid, m); close(); }}><Reply size={18} /><div className="grow t1">Balas</div></Press>}
        <Press className="row" onClick={() => { patchMessage(gid, m.id, { starred: !m.starred }); sfx('toggle'); close(); }}><Star size={18} color="var(--yellow)" /><div className="grow t1">{m.starred ? 'Hapus bintang' : 'Bintangin pesan'}</div></Press>
        {m.text && <Press className="row" onClick={async () => { await copyText(m.text); toast('Teks disalin', 'ok'); close(); }}><Copy size={18} /><div className="grow t1">Salin teks</div></Press>}
        {m.mine && !m.local && <Press className="row" onClick={async () => { await unsendMsg(gid, m.id); sfx('cancel'); toast('Pesan ditarik'); close(); }}><Trash2 size={18} color="var(--danger)" /><div className="grow t1" style={{ color: 'var(--danger)' }}>Tarik pesan (hapus buat semua)</div></Press>}
      </div>
    </>
  );
}

function Reacts({ m }) {
  const r = Object.values(m.reacts || {}).filter(Boolean);
  if (!r.length) return null;
  const c = {};
  r.forEach(e => { c[e] = (c[e] || 0) + 1; });
  return <div className="reacts">{Object.entries(c).map(([e, n]) => <span key={e}>{e}{n > 1 ? ` ${n}` : ''}</span>)}</div>;
}

function Meta({ m, gid, extra }) {
  const members = useStore(s => Object.keys(s.members[gid] || {}).length);
  const heard = (m.heardBy || []).length;
  return (
    <div className="meta">
      <span className="mono">{extra}</span>
      <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
        {!m.mine && !m.heard && m.type === 'voice' && <i className="unheard-dot" />}
        {hhmm(m.ts)}
        {m.mine && (m.status === 'sending' ? <Clock3 size={12} /> : m.status === 'failed' ? <span style={{ color: 'var(--danger)' }}>gagal</span>
          : m.type === 'voice' && heard ? <span style={{ color: 'var(--green)', display: 'inline-flex', alignItems: 'center', gap: 2 }}><Ear size={12} />{heard}/{Math.max(1, members - 1)}</span>
          : <CheckCheck size={13} color="var(--green)" />)}
      </span>
    </div>
  );
}

function Wave({ peaks = [], progress = 0 }) {
  return <div className="wave">{peaks.map((p, i) => <span key={i} className={i / peaks.length < progress ? 'on' : ''} style={{ height: `${Math.max(12, p * 100)}%` }} />)}</div>;
}

function Bubble({ m, gid, children, wide }) {
  const lp = useLongPress(() => openSheet(MsgActions, { gid, m }));
  return (
    <motion.div id={'m-' + m.id} className={`bubble-row ${m.mine ? 'mine' : ''}`} initial={{ opacity: 0, y: 12, scale: .96 }} animate={{ opacity: 1, y: 0, scale: 1 }}>
      {!m.mine && <Avatar name={m.name} color={m.color} emoji={m.emoji} size={32} />}
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: m.mine ? 'flex-end' : 'flex-start', minWidth: 0 }}>
        <div className="bubble" style={wide ? { minWidth: 230 } : { minWidth: 0 }} {...lp}>
          {!m.mine && <div className="who" style={{ color: m.color }}>{m.emoji ? m.emoji + ' ' : ''}{m.name}{m.starred ? ' ⭐' : ''}</div>}
          {m.mine && m.starred && <div className="who">⭐</div>}
          {m.reply && <div className="quote" onClick={() => document.getElementById('m-' + m.reply.id)?.scrollIntoView({ behavior: 'smooth', block: 'center' })}><b>{m.reply.name}</b><span>{m.reply.text}</span></div>}
          {children}
        </div>
        <Reacts m={m} />
      </div>
    </motion.div>
  );
}

function VoiceBubble({ m, gid }) {
  const playing = useStore(s => s.playing?.id === m.id ? s.playing : null);
  const speed = useStore(s => s.settings.speed || 1);
  return (
    <Bubble m={m} gid={gid} wide>
      <div className="voice">
        <button className="play" onClick={() => { tapFx(); player.play({ id: m.id, gid, from: m.from, name: m.name, color: m.color, dur: m.dur }); }} aria-label="Putar">
          {playing ? <Pause size={18} fill="currentColor" /> : <Play size={18} fill="currentColor" style={{ marginLeft: 2 }} />}
        </button>
        <Wave peaks={m.peaks} progress={playing?.progress || 0} />
        {m.fx && <span className="speed-chip">{m.fx === 'chipmunk' ? '🐿️' : '👹'}</span>}
        <button className="speed-chip" onClick={() => { tapFx(); const v = speed === 1 ? 1.5 : speed === 1.5 ? 2 : 1; setSetting('speed', v); player.setSpeed(v); }}>{speed}x</button>
      </div>
      <Meta m={m} gid={gid} extra={fmtDur(playing ? (playing.progress || 0) * m.dur : m.dur)} />
    </Bubble>
  );
}

function TextBubble({ m, gid }) {
  const quick = m.type === 'status';
  return (
    <Bubble m={m} gid={gid}>
      <div className={quick ? 'quick-text' : 'msg-text'}>{m.icon ? `${m.icon} ` : ''}{String(m.text).split(/(@[\w\u00C0-\u024F]+)/).map((p, i) => p.startsWith('@') ? <b key={i} className="mention">{p}</b> : p)}</div>
      <Meta m={m} gid={gid} />
    </Bubble>
  );
}

function PhotoBubble({ m, gid }) {
  const [url, setUrl] = useState(null);
  useEffect(() => { let u; voiceStore.get(m.id).then(b => { if (b) { u = URL.createObjectURL(b); setUrl(u); } }); return () => u && URL.revokeObjectURL(u); }, [m.id]);
  return (
    <Bubble m={m} gid={gid}>
      <div className="photo" style={{ aspectRatio: m.w && m.h ? `${m.w} / ${m.h}` : '4 / 3' }} onClick={() => url && openSheet(({ close }) => <img src={url} alt="" style={{ width: '100%', borderRadius: 16 }} onClick={close} />)}>
        {url ? <img src={url} alt="" /> : <ImageIco size={28} className="muted" />}
      </div>
      {m.caption && <div className="msg-text" style={{ marginTop: 6 }}>{m.caption}</div>}
      <Meta m={m} gid={gid} />
    </Bubble>
  );
}

function StickerBubble({ m, gid }) {
  const lp = useLongPress(() => openSheet(MsgActions, { gid, m }));
  return (
    <motion.div id={'m-' + m.id} className={`bubble-row ${m.mine ? 'mine' : ''}`} initial={{ scale: 0.3, rotate: -20 }} animate={{ scale: 1, rotate: 0 }} transition={{ type: 'spring', damping: 9 }}>
      {!m.mine && <Avatar name={m.name} color={m.color} emoji={m.emoji} size={32} />}
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: m.mine ? 'flex-end' : 'flex-start' }} {...lp}>
        <div className="sticker">{m.sticker}</div>
        <span className="muted" style={{ fontSize: 11 }}>{m.mine ? '' : m.name + ' · '}{hhmm(m.ts)}</span>
        <Reacts m={m} />
      </div>
    </motion.div>
  );
}

function PollCard({ m, gid }) {
  const me = S().profile.uid;
  const votes = m.votes || {};
  const total = Object.keys(votes).length;
  return (
    <motion.div id={'m-' + m.id} className="card roll" initial={{ scale: .9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }}>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', fontWeight: 700 }}><BarChart3 size={18} color="var(--primary)" /> {m.q}</div>
      {m.opts.map((o, i) => {
        const n = Object.values(votes).filter(v => v === i).length;
        return (
          <Press key={i} className={`poll-opt ${votes[me] === i ? 'on' : ''}`} onClick={() => { sendMsg(gid, 'vote', { target: m.id, opt: votes[me] === i ? null : i }); sfx('toggle'); }}>
            <span className="poll-fill" style={{ width: `${total ? (n / total) * 100 : 0}%` }} />
            <span>{votes[me] === i ? '✓ ' : ''}{o}</span><b>{n}</b>
          </Press>
        );
      })}
      <div className="muted" style={{ fontSize: 11.5 }}>{m.mine ? 'Kamu' : m.name} · {total} suara · {hhmm(m.ts)}</div>
    </motion.div>
  );
}

function EventCard({ m, gid }) {
  const me = S().profile.uid;
  const r = m.rsvp || {};
  const go = Object.values(r).filter(x => x.go).map(x => x.name);
  const when = new Date(m.at);
  const left = m.at - Date.now();
  return (
    <motion.div id={'m-' + m.id} className="card roll" style={{ borderColor: 'color-mix(in srgb, var(--primary) 40%, transparent)' }} initial={{ scale: .9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }}>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', fontWeight: 700 }}><CalendarDays size={18} color="var(--primary)" /> {m.title}</div>
      <div style={{ fontSize: 13.5 }}>🗓️ {when.toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long' })} · {when.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}{m.place ? ` · 📍 ${m.place}` : ''}</div>
      <div className="muted" style={{ fontSize: 12.5 }}>{left > 0 ? `${left > 86400000 ? Math.round(left / 86400000) + ' hari' : left > 3600000 ? Math.round(left / 3600000) + ' jam' : Math.round(left / 60000) + ' menit'} lagi` : 'Udah lewat'} · Ikut: {go.length ? go.join(', ') : 'belum ada'}</div>
      <div style={{ display: 'flex', gap: 8 }}>
        <button className={`btn sm ${r[me]?.go === true ? 'primary' : 'secondary'}`} style={{ flex: 1 }} onClick={() => { sendMsg(gid, 'rsvp', { target: m.id, go: true }); sfx('success'); }}>👍 Ikut</button>
        <button className={`btn sm ${r[me]?.go === false ? 'danger' : 'secondary'}`} style={{ flex: 1 }} onClick={() => { sendMsg(gid, 'rsvp', { target: m.id, go: false }); sfx('cancel'); }}>Nggak bisa</button>
      </div>
    </motion.div>
  );
}

function CheckinBubble({ m, gid }) {
  return (
    <Bubble m={m} gid={gid} wide>
      <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
        <div className="row-ico" style={{ background: 'var(--green-soft)', color: 'var(--green)' }}><MapPin size={18} /></div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontWeight: 700 }}>{m.mine ? 'Kamu' : m.name} check-in{m.place ? ` di ${m.place}` : ''}</div>
          <div className="mono muted" style={{ fontSize: 11.5 }}>{fmtCoord(m.lat, m.lng)} · ±{Math.round(m.acc || 0)} m</div>
        </div>
      </div>
      <button className="btn secondary sm" style={{ width: '100%', marginTop: 8 }} onClick={() => { tapFx(); openExternal(mapsLink(m.lat, m.lng)); }}><Navigation size={15} /> Buka di peta</button>
      <Meta m={m} gid={gid} />
    </Bubble>
  );
}

function RollcallCard({ m, gid }) {
  const members = useStore(s => s.members[gid] || EMPTY);
  const me = S().profile.uid;
  const ans = { [m.from]: { ok: true, name: m.name }, ...(m.answers || {}) };
  const total = Object.keys(members).length;
  const ok = Object.values(ans).filter(a => a.ok).length, help = Object.values(ans).filter(a => !a.ok).length;
  const mine = ans[me];
  return (
    <motion.div className="card roll" initial={{ scale: .9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }}>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', fontWeight: 700 }}><ShieldCheck size={18} color="var(--cyan)" /> {m.mine ? 'Kamu' : m.name} absen: semua aman?</div>
      <div className="roll-bar"><span style={{ width: `${(ok / Math.max(1, total)) * 100}%`, background: 'var(--green)' }} /><span style={{ width: `${(help / Math.max(1, total)) * 100}%`, background: 'var(--danger)' }} /></div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, fontSize: 12.5 }}>
        {Object.values(members).map(p => {
          const a = ans[p.uid] || (p.uid === m.from ? { ok: true } : null);
          return <span key={p.uid} className="chip" style={{ height: 28, fontSize: 12, borderColor: a ? (a.ok ? 'var(--green)' : 'var(--danger)') : undefined, color: a ? (a.ok ? 'var(--green)' : 'var(--danger)') : 'var(--muted)' }}>{a ? (a.ok ? '✓' : '!') : '…'} {p.name}</span>;
        })}
      </div>
      {!m.mine && (
        <div style={{ display: 'flex', gap: 8 }}>
          <button className={`btn sm ${mine?.ok === true ? 'primary' : 'secondary'}`} style={{ flex: 1 }} onClick={() => { sendMsg(gid, 'rollans', { target: m.id, ok: true }); set({ rollcall: null }); sfx('success'); }}><ShieldCheck size={16} /> Aman</button>
          <button className={`btn sm ${mine?.ok === false ? 'danger' : 'secondary'}`} style={{ flex: 1 }} onClick={() => { sendMsg(gid, 'rollans', { target: m.id, ok: false }); set({ rollcall: null }); sfx('error'); }}><ShieldAlert size={16} /> Butuh bantuan</button>
        </div>
      )}
      <div className="muted" style={{ fontSize: 11.5 }}>{hhmm(m.ts)} · {ok} aman{help ? ` · ${help} butuh bantuan` : ''}</div>
    </motion.div>
  );
}

function SosCard({ m }) {
  const phone = useStore(s => Object.values(s.members).map(g => g[m.from]).find(Boolean)?.phone);
  return (
    <motion.div className="card sos-card" initial={{ scale: .9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }}>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', fontWeight: 800 }}><Siren size={18} /> {m.mine ? 'Kamu kirim SOS' : `SOS dari ${m.name}`} · {hhmm(m.ts)}</div>
      {m.loc && <div className="mono" style={{ fontSize: 12 }}>{fmtCoord(m.loc.lat, m.loc.lng)} · ±{Math.round(m.loc.acc)} m</div>}
      {!m.mine && <div style={{ display: 'flex', gap: 8 }}>
        {m.loc && <button className="btn danger sm" style={{ flex: 1 }} onClick={() => openExternal(mapsLink(m.loc.lat, m.loc.lng))}><Navigation size={15} /> Arahkan</button>}
        {phone && <button className="btn danger sm" style={{ flex: 1 }} onClick={() => { window.location.href = `tel:+${phone}`; }}><Phone size={15} /> Telepon</button>}
      </div>}
    </motion.div>
  );
}

function SysMsg({ m }) {
  const icon = m.type === 'ping' ? <Bell size={16} /> : m.type === 'battery' ? <BatteryLow size={16} /> : m.type === 'meet' ? <Flag size={16} /> : m.type === 'geo' ? (m.in ? <LogIn size={16} /> : <LogOut size={16} />) : <Bell size={16} />;
  const who = m.mine ? 'Kamu' : m.name;
  const text = m.type === 'ping' ? `${who} manggil semua anggota` : m.type === 'battery' ? `Baterai ${who} tinggal ${m.level}%` : m.type === 'meet' ? (m.clear ? `${who} hapus titik kumpul` : `${who} pasang titik kumpul${m.label ? `: ${m.label}` : ''}`) : m.text;
  const cls = m.type === 'battery' ? 'sys-msg warn' : m.type === 'geo' ? 'sys-msg ok' : 'sys-msg';
  return <motion.div className={cls} initial={{ scale: .8, opacity: 0 }} animate={{ scale: 1, opacity: 1 }}>{icon}{text}<span style={{ opacity: .7, fontWeight: 500 }}>{hhmm(m.ts)}</span></motion.div>;
}

function dayLabel(ts) {
  const d = new Date(ts), now = new Date();
  const y = new Date(now); y.setDate(now.getDate() - 1);
  if (d.toDateString() === now.toDateString()) return 'Hari ini';
  if (d.toDateString() === y.toDateString()) return 'Kemarin';
  return d.toLocaleDateString('id-ID', { day: 'numeric', month: 'long' });
}

export function FeedList({ gid, msgs }) {
  let lastDay = '';
  return (
    <div className="feed">
      <div className="sys-msg" style={{ background: 'var(--surface)', color: 'var(--muted)', border: '1px solid var(--line)', fontWeight: 500, fontSize: 12 }}><Lock size={13} /> Terenkripsi end-to-end · pesan hilang dari server setelah 24 jam</div>
      {msgs.map(m => {
        const dl = dayLabel(m.ts);
        const sep = dl !== lastDay ? <div className="day-sep" key={'d' + m.id}>{dl}</div> : null;
        lastDay = dl;
        let el;
        if (m.type === 'voice') el = <VoiceBubble m={m} gid={gid} />;
        else if (m.type === 'text' || m.type === 'status') el = <TextBubble m={m} gid={gid} />;
        else if (m.type === 'checkin') el = <CheckinBubble m={m} gid={gid} />;
        else if (m.type === 'photo') el = <PhotoBubble m={m} gid={gid} />;
        else if (m.type === 'sticker') el = <StickerBubble m={m} gid={gid} />;
        else if (m.type === 'poll') el = <PollCard m={m} gid={gid} />;
        else if (m.type === 'event') el = <EventCard m={m} gid={gid} />;
        else if (m.type === 'rollcall') el = <RollcallCard m={m} gid={gid} />;
        else if (m.type === 'sos') el = <SosCard m={m} />;
        else el = <SysMsg m={m} />;
        return <React.Fragment key={m.id}>{sep}{el}</React.Fragment>;
      })}
    </div>
  );
}

export const STICKERS = ['😂', '🤣', '😍', '🥺', '😭', '😡', '🤔', '😴', '🥳', '😎', '🙏', '👍', '👋', '💪', '🔥', '❤️', '💔', '🎉', '🤝', '👀', '🫡', '🤫', '🥶', '🤯', '🍜', '🏃', '🚗', '🏠', '☕', '⚽'];

async function compressImage(file, maxSide, q) {
  const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = URL.createObjectURL(file); });
  const k = Math.min(1, maxSide / Math.max(img.width, img.height));
  const w = Math.round(img.width * k), h = Math.round(img.height * k);
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  c.getContext('2d').drawImage(img, 0, 0, w, h);
  URL.revokeObjectURL(img.src);
  const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', q));
  return { blob, w, h };
}

export function Composer({ gid }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const reply = useCompose(s => s.reply[gid]);
  const members = useStore(s => s.members[gid] || EMPTY);
  const fileRef = useRef(null);
  const inputRef = useRef(null);
  useEffect(() => { if (reply) setOpen(true); }, [reply?.id]);
  const send = async () => {
    const t = text.trim();
    if (!t) return;
    setText('');
    sfx('sent'); buzz('light');
    await sendMsg(gid, 'text', { text: t.slice(0, 500) });
    setReply(gid, null);
  };
  const pickPhoto = async e => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    try {
      const saver = S().settings.dataSaver;
      const { blob, w, h } = await compressImage(f, saver ? 720 : 1080, saver ? 0.5 : 0.62);
      if (blob.size > 260000) { toast('Fotonya kegedean', 'err'); return; }
      sfx('sent');
      await sendPhoto(gid, blob, { w, h, caption: text.trim() || undefined });
      setText(''); setReply(gid, null);
    } catch { toast('Gagal baca foto', 'err'); }
  };
  const stickers = () => openSheet(({ close }) => (
    <>
      <h3>Stiker</h3>
      <div className="sticker-grid">{STICKERS.map(e => <Press key={e} onClick={() => { sendMsg(gid, 'sticker', { sticker: e }); sfx('sent'); close(); }}>{e}</Press>)}</div>
    </>
  ));
  const mention = () => openSheet(({ close }) => (
    <>
      <h3>Sebut siapa?</h3>
      <div className="chip-row" style={{ marginTop: 10 }}>{Object.values(members).filter(m => m.uid !== S().profile.uid).map(m => (
        <Press key={m.uid} className="chip" style={{ height: 40 }} onClick={() => { setText(t => `${t}${t && !t.endsWith(' ') ? ' ' : ''}@${m.name.split(' ')[0]} `); setOpen(true); close(); setTimeout(() => inputRef.current?.focus(), 300); }}>@{m.name}</Press>
      ))}</div>
    </>
  ));
  return (
    <div className="composer">
      {reply && <div className="reply-bar"><Reply size={15} /><div style={{ flex: 1, minWidth: 0 }}><b>Balas {reply.name}</b><span>{reply.text}</span></div><button onClick={() => setReply(gid, null)}><X size={16} /></button></div>}
      <div className="quick-row">
        <Press className={`chip ${open ? 'on' : ''}`} onClick={() => setOpen(o => !o)} aria-label="Ketik">{open ? <X size={15} /> : <Keyboard size={15} />} Ketik</Press>
        <Press className="chip" onClick={() => fileRef.current?.click()} aria-label="Foto"><Camera size={15} /></Press>
        <Press className="chip" onClick={stickers} aria-label="Stiker"><Smile size={15} /></Press>
        <Press className="chip" onClick={mention} aria-label="Sebut"><AtSign size={15} /></Press>
        {QUICK.map(q => (
          <Press key={q.t} className="chip" onClick={() => { sfx('sent'); sendMsg(gid, 'status', { text: q.t, icon: q.i }); }}>{q.i} {q.t}</Press>
        ))}
      </div>
      <input ref={fileRef} type="file" accept="image/*" style={{ display: 'none' }} onChange={pickPhoto} />
      {open && (
        <motion.div className="text-row" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }}>
          <input ref={inputRef} className="input" autoFocus placeholder="Tulis pesan…" value={text} maxLength={500} onChange={e => setText(e.target.value)} onKeyDown={e => e.key === 'Enter' && send()} />
          <button className="btn primary" style={{ width: 52, padding: 0 }} disabled={!text.trim()} onClick={send} aria-label="Kirim"><Send size={19} /></button>
        </motion.div>
      )}
    </div>
  );
}

export function VoiceFxChip() {
  const [fx, setFx] = useState(compose.fx);
  const L = { none: '🎙️ Suara asli', chipmunk: '🐿️ Tupai', giant: '👹 Raksasa' };
  return <button className="fx-chip" onClick={() => { const n = fx === 'none' ? 'chipmunk' : fx === 'chipmunk' ? 'giant' : 'none'; compose.fx = n; setFx(n); tapFx(); }}><Wand2 size={12} /> {L[fx]}</button>;
}
