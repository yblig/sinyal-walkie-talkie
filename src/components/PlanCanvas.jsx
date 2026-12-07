import React, { useEffect, useRef, useState, useCallback } from 'react';
import { BedDouble, Sofa, Tv, CookingPot, Utensils, Bath, Laptop, Trees, Car, DoorOpen } from 'lucide-react';
const Icons = { BedDouble, Sofa, Tv, CookingPot, Utensils, Bath, Laptop, Trees, Car, DoorOpen };
import { ROOM_TYPES } from '../lib/rooms.js';
import { initials } from './ui.jsx';

const PX = 40;            // px per metre at scale 1
const SNAP = 0.5;         // metres
const snap = v => Math.round(v / SNAP) * SNAP;
const fmt = v => (Math.round(v * 10) / 10).toString().replace('.', ',');

// people: [{ uid, name, color, roomId, online, talking }]
export default function PlanCanvas({ plan, editable = false, tool = 'select', selectedId, onSelect, onRoomsChange, onDrawn, people = [], fitKey, highlightRoomId }) {
  const box = useRef(null);
  const [view, setView] = useState({ s: 1, tx: 20, ty: 20 });
  const [draft, setDraft] = useState(null);
  const pointers = useRef(new Map());
  const gesture = useRef(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const userMoved = useRef(false);

  const fit = useCallback(() => {
    const el = box.current;
    if (!el) return;
    const w = el.clientWidth, h = el.clientHeight;
    const rs = plan.rooms || [];
    let minX = 0, minY = 0, maxX = plan.w || 12, maxY = plan.h || 10;
    if (rs.length) {
      minX = Math.min(...rs.map(r => r.x)) - 1; minY = Math.min(...rs.map(r => r.y)) - 1;
      maxX = Math.max(...rs.map(r => r.x + r.w)) + 1; maxY = Math.max(...rs.map(r => r.y + r.h)) + 1;
    }
    const s = Math.min(w / ((maxX - minX) * PX), h / ((maxY - minY) * PX), 3);
    setView({ s, tx: (w - (maxX - minX) * PX * s) / 2 - minX * PX * s, ty: (h - (maxY - minY) * PX * s) / 2 - minY * PX * s });
  }, [plan.id, (plan.rooms || []).length]);

  useEffect(() => {
    const el = box.current;
    const ro = new ResizeObserver(() => { setSize({ w: el.clientWidth, h: el.clientHeight }); });
    ro.observe(el);
    setSize({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);
  const needFit = useRef(true);
  useEffect(() => { userMoved.current = false; needFit.current = true; }, [plan.id, fitKey]);
  useEffect(() => {
    if (!size.w) return;
    // editor: never jump on its own (only on open / "Pas layar"); viewer: keep fitted until the user pans
    if (needFit.current || (!editable && !userMoved.current)) { needFit.current = false; fit(); }
  }, [plan.id, fitKey, size.w, size.h, editable ? 0 : (plan.rooms || []).length]);

  const toWorld = (cx, cy) => {
    const r = box.current.getBoundingClientRect();
    return { x: (cx - r.left - view.tx) / (PX * view.s), y: (cy - r.top - view.ty) / (PX * view.s) };
  };

  function onDown(e) {
    box.current.setPointerCapture?.(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      userMoved.current = true;
      gesture.current = { kind: 'pinch', d0: Math.hypot(a.x - b.x, a.y - b.y), v0: view, mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } };
      setDraft(null);
      return;
    }
    const target = e.target.closest?.('[data-room]');
    const handle = e.target.closest?.('[data-handle]');
    const w = toWorld(e.clientX, e.clientY);
    if (editable && handle && selectedId) {
      const room = plan.rooms.find(r => r.id === selectedId);
      gesture.current = { kind: 'resize', corner: handle.dataset.handle, room: { ...room }, start: w };
      return;
    }
    if (editable && tool === 'draw' && !target) {
      const p = { x: snap(w.x), y: snap(w.y) };
      gesture.current = { kind: 'draw', start: p };
      setDraft({ x: p.x, y: p.y, w: 0, h: 0 });
      return;
    }
    if (target) {
      const id = target.dataset.room;
      const room = plan.rooms.find(r => r.id === id);
      gesture.current = { kind: editable && id === selectedId ? 'move' : 'tap', room: { ...room }, start: w, sx: e.clientX, sy: e.clientY, id };
      return;
    }
    gesture.current = { kind: 'pan', sx: e.clientX, sy: e.clientY, v0: view, moved: false };
  }

  function onMove(e) {
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const g = gesture.current;
    if (!g) return;
    if (g.kind === 'pinch' && pointers.current.size >= 2) {
      const [a, b] = [...pointers.current.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      const s = Math.max(0.25, Math.min(6, g.v0.s * d / g.d0));
      const r = box.current.getBoundingClientRect();
      const mx = g.mid.x - r.left, my = g.mid.y - r.top;
      setView({ s, tx: mx - (mx - g.v0.tx) * (s / g.v0.s), ty: my - (my - g.v0.ty) * (s / g.v0.s) });
      return;
    }
    if (g.kind === 'pan') {
      const dx = e.clientX - g.sx, dy = e.clientY - g.sy;
      if (Math.abs(dx) + Math.abs(dy) > 4) { g.moved = true; userMoved.current = true; }
      setView({ ...g.v0, tx: g.v0.tx + dx, ty: g.v0.ty + dy });
      return;
    }
    const w = toWorld(e.clientX, e.clientY);
    if (g.kind === 'draw') {
      const x1 = Math.min(g.start.x, snap(w.x)), y1 = Math.min(g.start.y, snap(w.y));
      const x2 = Math.max(g.start.x, snap(w.x)), y2 = Math.max(g.start.y, snap(w.y));
      setDraft({ x: x1, y: y1, w: x2 - x1, h: y2 - y1 });
    } else if (g.kind === 'tap') {
      if (Math.hypot(e.clientX - g.sx, e.clientY - g.sy) > 8) { gesture.current = { kind: 'pan', sx: e.clientX, sy: e.clientY, v0: view, moved: true }; }
    } else if (g.kind === 'move') {
      const nx = snap(g.room.x + (w.x - g.start.x)), ny = snap(g.room.y + (w.y - g.start.y));
      onRoomsChange?.(plan.rooms.map(r => (r.id === g.room.id ? { ...r, x: nx, y: ny } : r)), true);
    } else if (g.kind === 'resize') {
      const r0 = g.room;
      let { x, y, w: rw, h: rh } = r0;
      const dx = w.x - g.start.x, dy = w.y - g.start.y;
      if (g.corner.includes('r')) rw = Math.max(1, snap(r0.w + dx));
      if (g.corner.includes('b')) rh = Math.max(1, snap(r0.h + dy));
      if (g.corner.includes('l')) { const nx = Math.min(snap(r0.x + dx), r0.x + r0.w - 1); rw = r0.w + (r0.x - nx); x = nx; }
      if (g.corner.includes('t')) { const ny = Math.min(snap(r0.y + dy), r0.y + r0.h - 1); rh = r0.h + (r0.y - ny); y = ny; }
      onRoomsChange?.(plan.rooms.map(r => (r.id === r0.id ? { ...r, x, y, w: rw, h: rh } : r)), true);
    }
  }

  function onUp(e) {
    pointers.current.delete(e.pointerId);
    const g = gesture.current;
    if (pointers.current.size) { if (g?.kind === 'pinch') gesture.current = null; return; }
    gesture.current = null;
    if (!g) return;
    if (g.kind === 'draw') {
      const d = draft;
      setDraft(null);
      if (d && d.w >= 1 && d.h >= 1) onDrawn?.(d);
    } else if (g.kind === 'tap') onSelect?.(g.id);
    else if (g.kind === 'pan' && !g.moved) onSelect?.(null);
    else if (g.kind === 'move' || g.kind === 'resize') onRoomsChange?.(plan.rooms, false);
  }

  function onWheel(e) {
    userMoved.current = true;
    const r = box.current.getBoundingClientRect();
    const mx = e.clientX - r.left, my = e.clientY - r.top;
    const s = Math.max(0.25, Math.min(6, view.s * (e.deltaY < 0 ? 1.12 : 0.89)));
    setView({ s, tx: mx - (mx - view.tx) * (s / view.s), ty: my - (my - view.ty) * (s / view.s) });
  }

  const k = PX * view.s;
  const grid = [];
  const gx0 = Math.floor(-view.tx / k) - 1, gx1 = Math.ceil((size.w - view.tx) / k) + 1;
  const gy0 = Math.floor(-view.ty / k) - 1, gy1 = Math.ceil((size.h - view.ty) / k) + 1;
  if (gx1 - gx0 < 400) {
    for (let x = gx0; x <= gx1; x++) grid.push(<line key={'x' + x} x1={x * k + view.tx} x2={x * k + view.tx} y1={0} y2={size.h} stroke="var(--line)" strokeWidth={x % 5 === 0 ? 1.2 : 0.6} opacity={x % 5 === 0 ? 0.9 : 0.55} />);
    for (let y = gy0; y <= gy1; y++) grid.push(<line key={'y' + y} y1={y * k + view.ty} y2={y * k + view.ty} x1={0} x2={size.w} stroke="var(--line)" strokeWidth={y % 5 === 0 ? 1.2 : 0.6} opacity={y % 5 === 0 ? 0.9 : 0.55} />);
  }

  const byRoom = {};
  people.forEach(p => { if (p.roomId) (byRoom[p.roomId] ||= []).push(p); });

  return (
    <div ref={box} className="plan-box" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} onWheel={onWheel} style={{ cursor: tool === 'draw' ? 'crosshair' : 'grab' }}>
      <svg className="plan-svg" width={size.w} height={size.h}>
        {grid}
        {/* scale bar */}
        <g transform={`translate(14 ${size.h - 18})`}>
          <rect x="-6" y="-16" width={k * 2 + 12} height="26" rx="8" fill="var(--surface)" opacity=".85" />
          <line x1="0" x2={k * 2} y1="0" y2="0" stroke="var(--text)" strokeWidth="2.5" />
          <line x1="0" x2="0" y1="-5" y2="4" stroke="var(--text)" strokeWidth="2" /><line x1={k * 2} x2={k * 2} y1="-5" y2="4" stroke="var(--text)" strokeWidth="2" />
          <text x={k} y="-5" textAnchor="middle" fontSize="10" fontWeight="700" fill="var(--text)" fontFamily="var(--mono)">2 m</text>
        </g>
        <g transform={`translate(${view.tx} ${view.ty})`}>
          {(plan.rooms || []).map(r => {
            const t = ROOM_TYPES[r.type] || ROOM_TYPES.lain;
            const c = r.color || t.color;
            const sel = r.id === selectedId;
            const hl = r.id === highlightRoomId;
            const Icon = Icons[t.icon] || Icons.DoorOpen;
            const x = r.x * k, y = r.y * k, w = r.w * k, h = r.h * k;
            const occ = byRoom[r.id] || [];
            const fs = Math.max(11.5, Math.min(16, k * 0.36));
            const av = Math.max(18, Math.min(34, k * 0.7));
            return (
              <g key={r.id} data-room={r.id}>
                <rect x={x} y={y} width={w} height={h} rx={Math.min(10, k * 0.2)} fill={c} fillOpacity={occ.length ? 0.32 : hl ? 0.3 : 0.17}
                  stroke={c} strokeWidth={sel ? 3 : 1.8} strokeDasharray={sel ? '7 4' : undefined} />
                {occ.length > 0 && <rect x={x + 2} y={y + 2} width={w - 4} height={h - 4} rx={Math.min(9, k * 0.18)} fill="none" stroke={c} strokeWidth="2" opacity=".5"><animate attributeName="opacity" values=".7;.15;.7" dur="2.2s" repeatCount="indefinite" /></rect>}
                <Icon x={x + 8} y={y + 8} width={Math.max(12, fs + 3)} height={Math.max(12, fs + 3)} color={c} strokeWidth={2.2} />
                <text x={x + 8} y={y + 8 + fs + 3 + fs + 4} fontSize={fs} fontWeight="700" fill="var(--text)" fontFamily="var(--display)">{r.name}</text>
                {(editable || k > 30) && <text x={x + 8} y={y + 8 + fs + 3 + fs * 2 + 9} fontSize={Math.max(10, fs * 0.8)} fill="var(--muted)" fontFamily="var(--mono)">{fmt(r.w)}×{fmt(r.h)} m</text>}
                {editable && r.samples?.length > 0 && <g transform={`translate(${x + w - 22} ${y + 8})`}><circle cx="7" cy="7" r="8" fill="var(--green)" /><path d="M3.5 7.2l2.4 2.4 4.6-4.8" stroke="#052410" strokeWidth="2" fill="none" strokeLinecap="round" /></g>}
                {occ.map((p, i) => {
                  const per = Math.max(1, Math.floor((w - 12) / (av + 4)));
                  const cx = x + 8 + (i % per) * (av + 4) + av / 2, cy = y + h - 8 - av / 2 - Math.floor(i / per) * (av + 4);
                  return (
                    <g key={p.uid} opacity={p.online ? 1 : 0.55}>
                      {p.talking && <circle cx={cx} cy={cy} r={av / 2 + 5} fill="none" stroke="var(--green)" strokeWidth="3"><animate attributeName="r" values={`${av / 2 + 2};${av / 2 + 8};${av / 2 + 2}`} dur="1s" repeatCount="indefinite" /></circle>}
                      <circle cx={cx} cy={cy} r={av / 2} fill={p.color} stroke="#fff" strokeWidth="2.5" />
                      <text x={cx} y={cy + av * 0.15} textAnchor="middle" fontSize={av * 0.4} fontWeight="700" fill="#fff" fontFamily="var(--display)">{initials(p.name)}</text>
                    </g>
                  );
                })}
                {sel && editable && ['tl', 'tr', 'bl', 'br'].map(cn => (
                  <circle key={cn} data-handle={cn} cx={cn.includes('l') ? x : x + w} cy={cn.includes('t') ? y : y + h} r="11" fill="var(--surface)" stroke={c} strokeWidth="3" />
                ))}
              </g>
            );
          })}
          {draft && <g>
            <rect x={draft.x * k} y={draft.y * k} width={draft.w * k} height={draft.h * k} rx="8" fill="var(--primary)" fillOpacity=".2" stroke="var(--primary)" strokeWidth="2" strokeDasharray="6 4" />
            <text x={draft.x * k + draft.w * k / 2} y={draft.y * k + draft.h * k / 2 + 5} textAnchor="middle" fontSize="14" fontWeight="700" fill="var(--primary)" fontFamily="var(--mono)">{fmt(draft.w)} × {fmt(draft.h)} m</text>
          </g>}
        </g>
      </svg>
    </div>
  );
}

export { PX };

export function RoomIcon({ type, size = 18, color }) {
  const t = ROOM_TYPES[type] || ROOM_TYPES.lain;
  const I = Icons[t.icon] || DoorOpen;
  return <I size={size} color={color || t.color} />;
}
