import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Siren, Phone, Navigation, X, Flashlight, MessageSquare, ShieldCheck, ShieldAlert, Volume2, VolumeX } from 'lucide-react';
import { useStore, S, set } from '../store.js';
import { sendPing, sendMsg } from '../service.js';
import { sirenStart, sirenStop } from '../lib/siren.js';
import { buzz, sfx, tapFx } from '../lib/sfx.js';
import { openSheet, Avatar } from './ui.jsx';
import { SmsLocationSheet } from './sheets.jsx';
import { openExternal } from '../lib/device.js';
import { mapsLink, fmtCoord, distM, fmtDist } from '../lib/location.js';

function Strobe({ on }) {
  const [w, setW] = useState(false);
  useEffect(() => { if (!on) return; const t = setInterval(() => setW(x => !x), 220); return () => clearInterval(t); }, [on]);
  if (!on) return null;
  return <div className="strobe" style={{ background: w ? '#fff' : '#000' }} />;
}

const call = n => { window.location.href = `tel:${n}`; };

// My SOS: 5 s countdown (cancel), then alarm + location to the group (SMS if offline).
export function SosOverlay() {
  const sos = useStore(s => s.sosLocal);
  const conn = useStore(s => s.conn);
  const [n, setN] = useState(5);
  const [sent, setSent] = useState(false);
  const [siren, setSiren] = useState(true);
  const [strobe, setStrobe] = useState(false);
  useEffect(() => {
    if (!sos) { setN(5); setSent(false); setStrobe(false); sirenStop(); return; }
    buzz('heavy');
    const t = setInterval(() => setN(x => { if (x <= 1) { clearInterval(t); return 0; } sfx('tap'); buzz('medium'); return x - 1; }), 1000);
    return () => clearInterval(t);
  }, [sos]);
  useEffect(() => {
    if (!sos || n !== 0 || sent) return;
    setSent(true);
    if (siren) sirenStart(0.55);
    if (S().conn === 'online') for (const gid of new Set([sos.gid, ...Object.keys(S().groups)])) sendPing(gid, 'sos');
    else openSheet(SmsLocationSheet, { gid: sos.gid, sos: true });
  }, [n, sos]);
  const close = () => { sirenStop(); setStrobe(false); set({ sosLocal: null }); sfx('back'); };
  return (
    <AnimatePresence>
      {sos && (
        <motion.div className="sos-overlay" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
          <Strobe on={strobe} />
          <div className="sos-inner">
            {!sent ? (
              <>
                <Siren size={44} />
                <h1>Kirim SOS dalam</h1>
                <motion.div key={n} className="sos-count" initial={{ scale: 1.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }}>{n}</motion.div>
                <p>{sos.shake ? 'Kedeteksi HP digoyang. ' : ''}Semua grup dapet tanda darurat + lokasi kamu{conn !== 'online' ? ' (lewat SMS karena offline)' : ''}.</p>
                <button className="btn block sos-cancel" onClick={close}><X size={20} /> Batal</button>
                <button className="btn block sos-now" onClick={() => setN(0)}>Kirim sekarang</button>
              </>
            ) : (
              <>
                <Siren size={40} />
                <h1>SOS terkirim</h1>
                <p>{S().myLoc ? fmtCoord(S().myLoc.lat, S().myLoc.lng) : 'Lokasi belum ada'} · Tim kamu udah dikabarin.</p>
                <div className="sos-grid">
                  <button className="btn" onClick={() => call('112')}><Phone size={18} /> 112 Darurat</button>
                  <button className="btn" onClick={() => call('119')}><Phone size={18} /> 119 Ambulans</button>
                  <button className="btn" onClick={() => { setSiren(v => { v ? sirenStop() : sirenStart(0.55); return !v; }); }}>{siren ? <VolumeX size={18} /> : <Volume2 size={18} />} {siren ? 'Matikan sirine' : 'Nyalain sirine'}</button>
                  <button className="btn" onClick={() => setStrobe(v => !v)}><Flashlight size={18} /> {strobe ? 'Stop senter' : 'Senter layar'}</button>
                  <button className="btn" style={{ gridColumn: 'span 2' }} onClick={() => openSheet(SmsLocationSheet, { gid: sos.gid, sos: true })}><MessageSquare size={18} /> Kirim juga lewat SMS</button>
                </div>
                <button className="btn block sos-cancel" onClick={close}>Aku udah aman, tutup</button>
              </>
            )}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

// Someone else's SOS: full-screen alert with siren until acknowledged.
export function AlertOverlay() {
  const alert = useStore(s => s.alert);
  const myLoc = useStore(s => s.myLoc);
  const card = useStore(s => alert ? s.members[alert.gid]?.[alert.m.from] : null);
  const g = useStore(s => alert ? s.groups[alert.gid] : null);
  useEffect(() => { if (alert) { sirenStart(0.45); const t = setTimeout(sirenStop, 20000); return () => { clearTimeout(t); sirenStop(); }; } }, [alert?.m?.id]);
  if (!alert) return null;
  const m = alert.m;
  const loc = m.loc || card?.loc;
  const close = () => { sirenStop(); set({ alert: null }); };
  return (
    <motion.div className="sos-overlay" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
      <div className="sos-inner">
        <Avatar name={m.name} color={m.color} size={72} />
        <h1>{m.name} butuh bantuan!</h1>
        <p>SOS di grup {g?.name} · {new Date(m.ts).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}{loc && myLoc ? ` · ${fmtDist(distM(myLoc, loc))} dari kamu` : ''}</p>
        {loc && <p className="mono" style={{ fontSize: 13 }}>{fmtCoord(loc.lat, loc.lng)}</p>}
        <div className="sos-grid">
          {loc && <button className="btn" onClick={() => openExternal(mapsLink(loc.lat, loc.lng))}><Navigation size={18} /> Arahkan</button>}
          {card?.phone && <button className="btn" onClick={() => call('+' + card.phone)}><Phone size={18} /> Telepon {m.name}</button>}
          <button className="btn" onClick={() => call('112')}><Phone size={18} /> 112</button>
          <button className="btn" onClick={() => { sirenStop(); tapFx(); }}><VolumeX size={18} /> Stop sirine</button>
        </div>
        <button className="btn block sos-cancel" onClick={close}>Oke, aku tangani</button>
      </div>
    </motion.div>
  );
}

// Roll call prompt shown wherever you are.
export function RollcallBanner() {
  const rc = useStore(s => s.rollcall);
  if (!rc) return null;
  const answer = ok => { sendMsg(rc.gid, 'rollans', { target: rc.id, ok }); ok ? sfx('success') : sfx('error'); set({ rollcall: null }); };
  return (
    <motion.div className="roll-banner card" initial={{ y: -40, opacity: 0 }} animate={{ y: 0, opacity: 1 }}>
      <div style={{ fontWeight: 700 }}>{rc.name} nanya: kamu aman?</div>
      <div style={{ display: 'flex', gap: 8 }}>
        <button className="btn primary sm" style={{ flex: 1 }} onClick={() => answer(true)}><ShieldCheck size={16} /> Aman</button>
        <button className="btn danger sm" style={{ flex: 1 }} onClick={() => answer(false)}><ShieldAlert size={16} /> Butuh bantuan</button>
        <button className="icon-btn ghost" style={{ width: 38, height: 38 }} onClick={() => set({ rollcall: null })}><X size={16} /></button>
      </div>
    </motion.div>
  );
}
