import React, { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { ArrowLeft, Hand, SquarePlus, Trash2, Wifi, Loader2, Check, ScanSearch, Minus, Plus, Maximize, Pencil, Info, LayoutGrid } from 'lucide-react';
import { useStore, S, toast } from '../store.js';
import PlanCanvas, { RoomIcon } from '../components/PlanCanvas.jsx';
import { confirmDialog, Press } from '../components/ui.jsx';
import { ROOM_TYPES, recordRoom, roomStats, wifiAvailable, scanWifi, classify } from '../lib/rooms.js';
import { savePlan, deletePlan } from '../service.js';
import { randId } from '../lib/crypto.js';
import { nav } from '../nav.js';
import { sfx, buzz, tapFx } from '../lib/sfx.js';
import { requestLocationPermission } from '../lib/location.js';

const fmt = v => (Math.round(v * 10) / 10).toString().replace('.', ',');

function Stepper({ label, value, onChange, min = 1, max = 30 }) {
  return (
    <div style={{ flex: 1 }}>
      <div className="muted" style={{ fontSize: 11.5, fontWeight: 600, marginBottom: 4 }}>{label}</div>
      <div style={{ display: 'flex', alignItems: 'center', background: 'var(--surface2)', border: '1px solid var(--line2)', borderRadius: 12, height: 42 }}>
        <Press style={{ width: 40, height: 40, display: 'grid', placeItems: 'center' }} onClick={() => onChange(Math.max(min, value - 0.5))}><Minus size={16} /></Press>
        <b className="mono" style={{ flex: 1, textAlign: 'center', fontSize: 14 }}>{fmt(value)} m</b>
        <Press style={{ width: 40, height: 40, display: 'grid', placeItems: 'center' }} onClick={() => onChange(Math.min(max, value + 0.5))}><Plus size={16} /></Press>
      </div>
    </div>
  );
}

export default function PlanEditor({ planId, gid }) {
  const stored = useStore(s => s.plans[planId]);
  const [plan, setPlan] = useState(() => stored || { id: planId, gid, name: 'Rumah', w: 12, h: 10, rooms: [] });
  const [tool, setTool] = useState(stored?.rooms?.length ? 'select' : 'draw');
  const [sel, setSel] = useState(null);
  const [fitKey, setFitKey] = useState(0);
  const [rec, setRec] = useState(null);       // { roomId, p }
  const [test, setTest] = useState(null);
  const [editName, setEditName] = useState(false);
  const saveT = useRef(null);
  const latest = useRef(plan);
  latest.current = plan;

  // merge incoming samples from other members while editing
  useEffect(() => {
    if (!stored || stored.updatedAt <= (latest.current.updatedAt || 0)) return;
    setPlan(p => ({ ...p, rooms: p.rooms.map(r => ({ ...r, samples: stored.rooms.find(x => x.id === r.id)?.samples || r.samples })) }));
  }, [stored?.updatedAt]);

  function commit(next, live = false) {
    setPlan(next);
    clearTimeout(saveT.current);
    if (!live) saveT.current = setTimeout(async () => { const p = await savePlan(latest.current); setPlan(x => ({ ...x, updatedAt: p.updatedAt })); }, 700);
  }
  useEffect(() => () => { clearTimeout(saveT.current); if (latest.current.rooms.length || S().plans[planId]) savePlan(latest.current); }, []);

  const room = plan.rooms.find(r => r.id === sel);
  const setRooms = (rooms, live) => commit({ ...plan, rooms }, live);
  const patchRoom = (id, patch) => setRooms(plan.rooms.map(r => (r.id === id ? { ...r, ...patch } : r)));

  function onDrawn(d) {
    const n = plan.rooms.length + 1;
    const r = { id: randId(4), name: `Ruangan ${n}`, type: 'lain', ...d, samples: [] };
    sfx('confirm'); buzz('light');
    setRooms([...plan.rooms, r]);
    setSel(r.id);
    setTool('select');
  }

  function quickAdd() {
    tapFx();
    const maxX = plan.rooms.reduce((m, r) => Math.max(m, r.x + r.w), 0);
    const r = { id: randId(4), name: `Ruangan ${plan.rooms.length + 1}`, type: 'lain', x: maxX, y: 0, w: 3, h: 3, samples: [] };
    setRooms([...plan.rooms, r]); setSel(r.id); setFitKey(k => k + 1);
  }

  async function doRecord() {
    if (!wifiAvailable()) { sfx('error'); toast('Rekam sinyal cuma bisa di HP Android', 'err'); return; }
    if (!(await requestLocationPermission())) { sfx('error'); toast('Butuh izin lokasi buat scan Wi-Fi', 'err'); return; }
    tapFx();
    const id = room.id;
    setRec({ roomId: id, p: 0 });
    try {
      const samples = await recordRoom(p => setRec({ roomId: id, p }));
      const cur = latest.current.rooms.find(r => r.id === id);
      const next = { ...latest.current, rooms: latest.current.rooms.map(r => (r.id === id ? { ...r, samples: [...(cur.samples || []), ...samples].slice(-24) } : r)) };
      commit(next);
      sfx('success'); buzz('success');
      toast(`Sinyal ${cur.name} kerekam (${Object.keys(samples[0].aps).length} Wi-Fi)`, 'ok');
    } catch (e) {
      sfx('error'); buzz('error');
      toast(e.message === 'WIFI_OFF' ? 'Nyalain Wi-Fi dulu (nggak perlu konek)' : e.message === 'NO_AP' ? 'Nggak ada sinyal Wi-Fi kebaca. Nyalain Lokasi & Wi-Fi' : 'Gagal scan Wi-Fi', 'err', 3500);
    } finally { setRec(null); }
  }

  async function doTest() {
    if (!wifiAvailable()) { sfx('error'); toast('Tes deteksi cuma bisa di HP Android', 'err'); return; }
    tapFx();
    setTest({ busy: true });
    try {
      const { aps } = await scanWifi(true);
      const c = classify(aps);
      setTest({ result: c });
      c && !c.none ? sfx('success') : sfx('error');
    } catch { setTest({ result: null }); sfx('error'); }
  }

  async function removeRoom() {
    if (!(await confirmDialog({ title: `Hapus ${room.name}?`, text: 'Rekaman sinyal ruangan ini ikut kehapus.', ok: 'Hapus', danger: true }))) return;
    sfx('cancel');
    setRooms(plan.rooms.filter(r => r.id !== room.id));
    setSel(null);
  }

  async function removePlan() {
    if (!(await confirmDialog({ title: `Hapus denah "${plan.name}"?`, text: 'Denah ini hilang juga buat semua anggota grup.', ok: 'Hapus', danger: true }))) return;
    clearTimeout(saveT.current);
    latest.current = { ...latest.current, rooms: [] };
    await deletePlan(plan);
    sfx('cancel');
    nav.pop();
  }

  const calibrated = plan.rooms.filter(r => r.samples?.length).length;

  return (
    <>
      <div className="header">
        <button className="icon-btn" onClick={() => { sfx('back'); nav.pop(); }}><ArrowLeft size={20} /></button>
        <div className="title">
          {editName ? <input className="input" autoFocus style={{ height: 42 }} value={plan.name} maxLength={24} onChange={e => setPlan({ ...plan, name: e.target.value })} onBlur={() => { setEditName(false); commit({ ...plan, name: plan.name.trim() || 'Denah' }); }} onKeyDown={e => e.key === 'Enter' && e.target.blur()} />
            : <Press onClick={() => setEditName(true)} style={{ textAlign: 'left' }}><h2 style={{ display: 'flex', alignItems: 'center', gap: 6 }}>{plan.name} <Pencil size={14} className="muted" /></h2>
              <div className="sub">{plan.rooms.length} ruangan · {calibrated} udah direkam</div></Press>}
        </div>
        {S().plans[planId] && <button className="icon-btn ghost" onClick={removePlan}><Trash2 size={19} color="var(--danger)" /></button>}
      </div>
      <div className="plan-toolbar">
        <Press className={`chip ${tool === 'select' ? 'on' : ''}`} onClick={() => setTool('select')}><Hand size={15} /> Pilih & geser</Press>
        <Press className={`chip ${tool === 'draw' ? 'on' : ''}`} onClick={() => { setTool('draw'); setSel(null); }}><SquarePlus size={15} /> Gambar ruangan</Press>
        <Press className="chip" onClick={quickAdd}><LayoutGrid size={15} /> Tambah 3×3</Press>
        <Press className="chip" onClick={() => setFitKey(k => k + 1)}><Maximize size={15} /> Pas layar</Press>
      </div>
      <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', position: 'relative' }}>
        <PlanCanvas plan={plan} editable tool={tool} selectedId={sel} onSelect={id => { if (id !== sel) { if (id) tapFx(); setSel(id); setTest(null); } }} onRoomsChange={setRooms} onDrawn={onDrawn} fitKey={fitKey} highlightRoomId={test?.result?.roomId} />
        {tool === 'draw' && !plan.rooms.length && (
          <div style={{ position: 'absolute', left: 16, right: 16, top: 16, pointerEvents: 'none' }} className="card">
            <div style={{ padding: 14, display: 'flex', gap: 10, alignItems: 'center', fontSize: 13.5 }}><Info size={18} color="var(--primary)" /> Geser jari di grid buat gambar ruangan. 1 kotak kecil = 50 cm.</div>
          </div>
        )}
      </div>
      <AnimatePresence mode="wait">
        <motion.div key={room ? 'room' : 'list'} initial={{ y: 30, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 30, opacity: 0 }} transition={{ duration: .2 }}
          style={{ background: 'var(--surface)', borderTop: '1px solid var(--line2)', borderRadius: '24px 24px 0 0', padding: '14px 16px calc(var(--bottom) + 14px)', maxHeight: '48%', overflowY: 'auto' }}>
          {room ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ display: 'flex', gap: 10 }}>
                <input className="input" style={{ height: 46 }} value={room.name} maxLength={20} onChange={e => patchRoom(room.id, { name: e.target.value })} />
                <button className="icon-btn" style={{ width: 46, height: 46 }} onClick={removeRoom}><Trash2 size={18} color="var(--danger)" /></button>
              </div>
              <div style={{ display: 'flex', gap: 8, overflowX: 'auto', margin: '0 -16px', padding: '0 16px' }}>
                {Object.entries(ROOM_TYPES).map(([k, t]) => (
                  <Press key={k} className={`chip ${room.type === k ? 'on' : ''}`} onClick={() => {
                    const auto = /^Ruangan \d+$/.test(room.name) || Object.values(ROOM_TYPES).some(x => x.label === room.name);
                    patchRoom(room.id, { type: k, ...(auto ? { name: t.label } : {}) });
                  }}><RoomIcon type={k} size={15} /> {t.label}</Press>
                ))}
              </div>
              <div style={{ display: 'flex', gap: 10 }}>
                <Stepper label="Lebar" value={room.w} onChange={v => patchRoom(room.id, { w: v })} />
                <Stepper label="Panjang" value={room.h} onChange={v => patchRoom(room.id, { h: v })} />
              </div>
              <div className="card" style={{ padding: 12, background: 'var(--surface2)', display: 'flex', alignItems: 'center', gap: 12 }}>
                <div className="row-ico" style={{ background: room.samples?.length ? 'var(--green-soft)' : 'var(--primary-soft)', color: room.samples?.length ? 'var(--green)' : 'var(--primary)' }}><Wifi size={18} /></div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 650, fontSize: 14 }}>{room.samples?.length ? `${roomStats(room).samples} rekaman · ${roomStats(room).aps} Wi-Fi` : 'Sinyal belum direkam'}</div>
                  <div className="muted" style={{ fontSize: 12 }}>Berdiri di tengah {room.name}, lalu rekam. Ulangi di beberapa titik biar makin akurat.</div>
                </div>
              </div>
              <button className="btn primary block" disabled={!!rec} onClick={doRecord}>
                {rec ? <><Loader2 size={18} className="spin" /> Merekam… {Math.round(rec.p * 100)}%</> : <><Wifi size={18} /> {room.samples?.length ? 'Rekam lagi di sini' : 'Rekam sinyal di sini'}</>}
              </button>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <b style={{ flex: 1, fontFamily: 'var(--display)', fontSize: 16 }}>Ruangan</b>
                <button className="btn secondary sm" disabled={!calibrated || test?.busy} onClick={doTest}>{test?.busy ? <Loader2 size={15} className="spin" /> : <ScanSearch size={15} />} Tes deteksi</button>
              </div>
              {test?.result !== undefined && !test.busy && (
                <div className="card" style={{ padding: 12, background: test.result && !test.result.none ? 'var(--green-soft)' : 'var(--danger-soft)', borderColor: 'transparent', fontSize: 13.5, fontWeight: 600 }}>
                  {test.result && !test.result.none ? `Kamu kedeteksi di ${test.result.name} (yakin ${Math.round(test.result.conf * 100)}%)` : 'Belum yakin kamu di ruangan mana. Rekam lebih banyak titik.'}
                </div>
              )}
              {plan.rooms.length ? plan.rooms.map(r => (
                <Press key={r.id} className="row" style={{ background: 'var(--surface2)', borderRadius: 14, minHeight: 52 }} onClick={() => { setSel(r.id); setTool('select'); }}>
                  <RoomIcon type={r.type} size={20} />
                  <div className="grow"><div className="t1" style={{ fontSize: 14 }}>{r.name}</div><div className="t2 mono">{fmt(r.w)}×{fmt(r.h)} m · {fmt(r.w * r.h)} m²</div></div>
                  {r.samples?.length ? <span style={{ color: 'var(--green)', fontSize: 12.5, fontWeight: 650, display: 'flex', gap: 4, alignItems: 'center' }}><Check size={15} /> Siap</span>
                    : <span style={{ color: 'var(--primary)', fontSize: 12.5, fontWeight: 650 }}>Rekam</span>}
                </Press>
              )) : <p className="muted" style={{ fontSize: 13.5 }}>Belum ada ruangan. Pilih "Gambar ruangan" lalu geser jari di grid, atau tap "Tambah 3×3".</p>}
            </div>
          )}
        </motion.div>
      </AnimatePresence>
    </>
  );
}
