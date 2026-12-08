import React from 'react';
import { motion } from 'framer-motion';
import { Plus, KeyRound, Users, Mic, Mail, Check, X, Lock } from 'lucide-react';
import { useStore, isOnline, EMPTY, EMPTY_A, useShallow2 } from '../store.js';
import { Conn, Empty, Logo, RadioArt, openSheet, Avatar, Press, ConnBanner } from '../components/ui.jsx';
import { CreateGroupSheet, JoinGroupSheet, LcdBadge } from '../components/sheets.jsx';
import { frequency, acceptInvite, declineInvite } from '../service.js';
import { timeAgo } from '../lib/location.js';
import { nav } from '../nav.js';
import { sfx, buzz, tapFx } from '../lib/sfx.js';
import { toast } from '../store.js';
import { isIOS, isStandalone, isWeb } from '../lib/device.js';
import PushCard from '../components/PushCard.jsx';
import { storage } from '../lib/storage.js';
import { Share as ShareIcon, PlusSquare, X as XIcon } from 'lucide-react';
import { useState } from 'react';

function InstallHint() {
  const [hide, setHide] = useState(() => storage.get('hideA2HS', false));
  if (hide || !isWeb || !isIOS() || isStandalone()) return null;
  return (
    <div className="card" style={{ padding: 14, display: 'flex', gap: 12, alignItems: 'center', borderColor: 'color-mix(in srgb, var(--cyan) 40%, transparent)' }}>
      <PlusSquare size={22} color="var(--cyan)" style={{ flexShrink: 0 }} />
      <div style={{ flex: 1, fontSize: 13.5, lineHeight: 1.45 }}>Biar kayak aplikasi: tap <ShareIcon size={14} style={{ verticalAlign: -2 }} /> <b>Bagikan</b> di Safari, lalu <b>Tambah ke Layar Utama</b>.</div>
      <button className="icon-btn ghost" style={{ width: 36, height: 36 }} onClick={() => { storage.set('hideA2HS', true); setHide(true); }} aria-label="Tutup"><XIcon size={16} /></button>
    </div>
  );
}

function ChannelCard({ g, i }) {
  const members = useStore(s => s.members[g.gid] || EMPTY);
  useStore(s => s.pres);
  const rx = useStore(s => s.rx?.gid === g.gid ? s.rx : null);
  const list = Object.values(members);
  const online = list.filter(m => isOnline(m.uid, m)).length;
  return (
    <motion.div initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.04 }} className="card">
      <Press className="ch-card" onClick={() => nav.push('channel', { gid: g.gid })}>
        <LcdBadge gid={g.gid} color={g.color} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <b style={{ fontFamily: 'var(--display)', fontSize: 17, flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{g.emoji ? g.emoji + ' ' : ''}{g.name}</b>
            {g.pinned && <span title="Dipin">📌</span>}{g.muted && <span title="Dibisukan">🔕</span>}
            {g.unread > 0 && <span className="badge" style={g.muted ? { background: 'var(--surface3)', color: 'var(--text2)' } : undefined}>{g.unread}</span>}
          </div>
          <div className="mono" style={{ fontSize: 11.5, color: 'var(--muted)', marginTop: 2 }}>{frequency(g.gid)} MHz · <Lock size={10} style={{ verticalAlign: -1 }} /> E2E</div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 7, fontSize: 12.5 }}>
            {rx ? <span style={{ color: 'var(--green)', fontWeight: 650, display: 'flex', alignItems: 'center', gap: 5 }}><Mic size={13} /> {rx.name} lagi ngomong…</span> : (
              <>
                <span style={{ display: 'flex' }}>{list.slice(0, 4).map((m, j) => <span key={m.uid} style={{ marginLeft: j ? -8 : 0 }}><Avatar name={m.name} color={m.color} size={22} /></span>)}</span>
                <span style={{ color: online > 1 ? 'var(--green)' : 'var(--muted)', fontWeight: 600 }}>{online} online</span>
                <span className="faint">·</span>
                <span className="muted" style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{g.lastText || `${list.length} anggota`}</span>
              </>
            )}
          </div>
        </div>
      </Press>
    </motion.div>
  );
}

function InviteCard({ inv }) {
  return (
    <motion.div layout initial={{ opacity: 0, scale: .95 }} animate={{ opacity: 1, scale: 1 }} className="card" style={{ padding: 14, borderColor: 'color-mix(in srgb, var(--primary) 45%, transparent)', background: 'linear-gradient(150deg, var(--primary-soft), var(--surface) 70%)' }}>
      <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
        <Avatar name={inv.from.name} color={inv.from.color} size={42} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--primary)', display: 'flex', gap: 5, alignItems: 'center' }}><Mail size={13} /> UNDANGAN</div>
          <div style={{ fontWeight: 600, marginTop: 2 }}>{inv.from.name} ngajak kamu ke <b>{inv.groupName}</b></div>
        </div>
      </div>
      <div style={{ display: 'flex', gap: 10, marginTop: 12 }}>
        <button className="btn secondary sm" style={{ flex: 1 }} onClick={() => { sfx('cancel'); declineInvite(inv); }}><X size={16} /> Tolak</button>
        <button className="btn primary sm" style={{ flex: 1 }} onClick={async () => {
          tapFx();
          try { const r = await acceptInvite(inv); sfx('success'); buzz('success'); nav.push('channel', { gid: r.gid }); }
          catch { sfx('error'); toast('Gagal gabung, coba lagi', 'err'); }
        }}><Check size={16} /> Gabung</button>
      </div>
    </motion.div>
  );
}

export default function Channels() {
  const groups = useShallow2(s => Object.values(s.groups).sort((a, b) => (!!b.pinned - !!a.pinned) || (b.lastTs || 0) - (a.lastTs || 0)));
  const invites = useStore(s => s.invites);
  const me = useStore(s => s.profile);
  return (
    <>
      <div className="header">
        <Logo size={40} />
        <div className="title"><h1>Kanal</h1><div className="sub"><Conn /></div></div>
        <button className="icon-btn" onClick={() => { tapFx(); openSheet(JoinGroupSheet); }} aria-label="Gabung"><KeyRound size={20} /></button>
      </div>
      <ConnBanner />
      <div className="scroll tab-pad">
        <div className="pad" style={{ display: 'flex', flexDirection: 'column', gap: 12, paddingTop: 4 }}>
          <InstallHint />
          <PushCard />
          {invites.map(inv => <InviteCard key={inv.id} inv={inv} />)}
          {groups.map((g, i) => <ChannelCard key={g.gid} g={g} i={i} />)}
          {!groups.length && (
            <Empty art={<motion.div animate={{ rotate: [-3, 3, -3] }} transition={{ repeat: Infinity, duration: 4, ease: 'easeInOut' }}><RadioArt size={170} /></motion.div>}
              title={`Halo ${me?.name || ''}, belum ada kanal`}
              text="Bikin grup buat tim kamu, atau gabung pakai kode undangan dari teman."
              action={<div style={{ display: 'flex', flexDirection: 'column', gap: 10, width: '100%', maxWidth: 300, marginTop: 8 }}>
                <button className="btn primary block" onClick={() => { tapFx(); openSheet(CreateGroupSheet); }}><Plus size={19} /> Bikin grup</button>
                <button className="btn secondary block" onClick={() => { tapFx(); openSheet(JoinGroupSheet); }}><KeyRound size={18} /> Gabung pakai kode</button>
              </div>} />
          )}
          {groups.length > 0 && (
            <div style={{ display: 'flex', gap: 10, marginTop: 4 }}>
              <button className="btn primary" style={{ flex: 1 }} onClick={() => { tapFx(); openSheet(CreateGroupSheet); }}><Plus size={19} /> Grup baru</button>
              <button className="btn secondary" style={{ flex: 1 }} onClick={() => { tapFx(); openSheet(JoinGroupSheet); }}><Users size={18} /> Gabung</button>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
