import React, { useEffect } from 'react';
import { create } from 'zustand';
import { motion, AnimatePresence } from 'framer-motion';
import { Check, AlertTriangle, Info } from 'lucide-react';
import { useStore, isOnline } from '../store.js';
import { native } from '../lib/native.js';
import { sfx, buzz, tapFx } from '../lib/sfx.js';

// ---------------------------------------------------------------- overlay stack
export const useUI = create(() => ({ layers: [] }));
let lid = 0;
export function openSheet(Comp, props = {}) {
  const id = ++lid;
  sfx('whoosh');
  useUI.setState(s => ({ layers: [...s.layers, { id, kind: 'sheet', Comp, props }] }));
  return () => closeLayer(id);
}
export function openDialog(Comp, props = {}) {
  const id = ++lid;
  useUI.setState(s => ({ layers: [...s.layers, { id, kind: 'dialog', Comp, props }] }));
  return () => closeLayer(id);
}
export function closeLayer(id) { useUI.setState(s => ({ layers: s.layers.filter(l => l.id !== id) })); }
export function closeTop() {
  const l = useUI.getState().layers;
  if (!l.length) return false;
  closeLayer(l[l.length - 1].id);
  sfx('back');
  return true;
}

export function confirmDialog({ title, text, ok = 'Ya', cancel = 'Batal', danger = false }) {
  return new Promise(resolve => {
    const close = openDialog(({ close: c }) => (
      <>
        <h3>{title}</h3>
        {text && <p className="muted" style={{ lineHeight: 1.5, fontSize: 14.5 }}>{text}</p>}
        <div style={{ display: 'flex', gap: 10, marginTop: 20 }}>
          <button className="btn secondary" style={{ flex: 1 }} onClick={() => { tapFx(); c(); resolve(false); }}>{cancel}</button>
          <button className={`btn ${danger ? 'danger' : 'primary'}`} style={{ flex: 1 }} onClick={() => { sfx('confirm'); buzz('tap'); c(); resolve(true); }}>{ok}</button>
        </div>
      </>
    ), { onDismiss: () => resolve(false) });
    void close;
  });
}

export function Layers() {
  const layers = useUI(s => s.layers);
  useEffect(() => native.onBack(() => closeTop()), []);
  return (
    <AnimatePresence>
      {layers.map(l => {
        const close = () => closeLayer(l.id);
        const dismiss = () => { l.props.onDismiss?.(); close(); sfx('back'); };
        if (l.kind === 'sheet') return (
          <React.Fragment key={l.id}>
            <motion.div className="backdrop" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={dismiss} />
            <motion.div className="sheet" initial={{ y: '100%' }} animate={{ y: 0 }} exit={{ y: '100%' }}
              transition={{ type: 'spring', damping: 30, stiffness: 320 }}
              drag="y" dragConstraints={{ top: 0, bottom: 0 }} dragElastic={{ top: 0, bottom: 0.6 }}
              dragListener={false} id={'sheet-' + l.id}>
              <div className="grab" />
              <l.Comp {...l.props} close={close} />
            </motion.div>
          </React.Fragment>
        );
        return (
          <React.Fragment key={l.id}>
            <motion.div className="backdrop" style={{ zIndex: 60 }} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={dismiss} />
            <motion.div className="dialog" initial={{ opacity: 0, scale: .85, y: '-50%' }} animate={{ opacity: 1, scale: 1, y: '-50%' }} exit={{ opacity: 0, scale: .9, y: '-50%' }}
              transition={{ type: 'spring', damping: 22, stiffness: 300 }}>
              <l.Comp {...l.props} close={close} />
            </motion.div>
          </React.Fragment>
        );
      })}
    </AnimatePresence>
  );
}

export function Toasts() {
  const toasts = useStore(s => s.toasts);
  return (
    <div className="toasts">
      <AnimatePresence>
        {toasts.map(t => (
          <motion.div key={t.id} className={`toast ${t.kind}`} initial={{ opacity: 0, y: -20, scale: .9 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -10, scale: .95 }}>
            {t.kind === 'ok' ? <Check size={16} color="var(--green)" /> : t.kind === 'danger' ? <AlertTriangle size={16} /> : t.kind === 'err' ? <AlertTriangle size={16} color="var(--danger)" /> : <Info size={16} color="var(--cyan)" />}
            {t.text}
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}

// ---------------------------------------------------------------- bits
export function initials(name = '') {
  const p = name.trim().split(/\s+/).filter(Boolean);
  if (!p.length) return '?';
  return (p[0][0] + (p[1]?.[0] || '')).toUpperCase();
}

export function Avatar({ name, color = '#ff7a1a', size = 44, online, ring, emoji }) {
  return (
    <div className="avatar" style={{ width: size, height: size, fontSize: size * 0.38,
      background: `radial-gradient(circle at 30% 25%, color-mix(in srgb, ${color} 55%, #fff), ${color} 55%, color-mix(in srgb, ${color} 70%, #000))`,
      boxShadow: ring ? `0 0 0 3px var(--bg), 0 0 0 5px ${ring}` : undefined }}>
      {emoji ? <span style={{ fontSize: size * 0.55, textShadow: 'none' }}>{emoji}</span> : initials(name)}
      {online !== undefined && <span className={`dot ${online ? 'on' : ''}`} />}
    </div>
  );
}

export function MemberAvatar({ gid, uid, size = 44 }) {
  const card = useStore(s => s.members[gid]?.[uid]);
  useStore(s => s.pres[uid]);
  if (!card) return null;
  return <Avatar name={card.name} color={card.color} size={size} online={isOnline(uid, card)} />;
}

export function Toggle({ on, onChange }) {
  return <button className={`toggle ${on ? 'on' : ''}`} onClick={() => { sfx('toggle'); buzz('tap'); onChange(!on); }} aria-pressed={on} />;
}

export function Seg({ items, value, onChange }) {
  return (
    <div className="seg">
      {items.map(it => (
        <button key={it.id} className={value === it.id ? 'on' : ''} onClick={() => { if (value !== it.id) { tapFx(); onChange(it.id); } }}>
          {value === it.id && <motion.span layoutId={'seg-' + items.map(i => i.id).join()} className="seg-bg" transition={{ type: 'spring', damping: 26, stiffness: 380 }} />}
          {it.icon}{it.label}
          {it.badge ? <span className="badge" style={{ minWidth: 16, height: 16, fontSize: 10 }}>{it.badge}</span> : null}
        </button>
      ))}
    </div>
  );
}

export function Conn() {
  const conn = useStore(s => s.conn);
  const label = conn === 'online' ? 'Terhubung' : conn === 'connecting' ? 'Menghubungkan…' : 'Offline';
  return <span className={`conn ${conn}`}><i />{label}</span>;
}

export function Empty({ art, title, text, action }) {
  return (
    <motion.div className="empty" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}>
      {art}
      <h3>{title}</h3>
      {text && <p>{text}</p>}
      {action}
    </motion.div>
  );
}

export function Press({ children, onClick, className = '', style, ...rest }) {
  return <button className={className} style={style} onClick={e => { tapFx(); onClick?.(e); }} {...rest}>{children}</button>;
}

// ---------------------------------------------------------------- art
export function Logo({ size = 64 }) {
  return <img src="art/logo.png" width={size} height={size} alt="" draggable="false" style={{ borderRadius: size * 0.25, boxShadow: '0 4px 14px rgba(255,122,26,.25)', flexShrink: 0 }} />;
}

export function RadioArt({ size = 170 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 200 200">
      <defs>
        <linearGradient id="ra-body" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#3a4640" /><stop offset="1" stopColor="#151b18" /></linearGradient>
        <radialGradient id="ra-btn" cx=".35" cy=".3" r=".8"><stop offset="0" stopColor="#ffb070" /><stop offset=".6" stopColor="#ff7a1a" /><stop offset="1" stopColor="#c9500a" /></radialGradient>
        <linearGradient id="ra-lcd" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#bff5d4" /><stop offset="1" stopColor="#6fd69c" /></linearGradient>
      </defs>
      <ellipse cx="100" cy="188" rx="50" ry="7" fill="#000" opacity=".3" />
      <rect x="118" y="8" width="12" height="46" rx="6" fill="#27302b" stroke="#0b0f0d" strokeWidth="3" />
      <rect x="58" y="40" width="88" height="140" rx="22" fill="url(#ra-body)" stroke="#0b0f0d" strokeWidth="4" />
      <rect x="64" y="44" width="76" height="20" rx="10" fill="#fff" opacity=".06" />
      <rect x="70" y="56" width="64" height="34" rx="8" fill="url(#ra-lcd)" stroke="#0b0f0d" strokeWidth="3" />
      <text x="102" y="79" textAnchor="middle" fontFamily="JetBrains Mono, monospace" fontSize="15" fontWeight="700" fill="#14402a">CH 07</text>
      <circle cx="102" cy="132" r="28" fill="url(#ra-btn)" stroke="#0b0f0d" strokeWidth="3.5" />
      <g fill="#5a2000" opacity=".45">{[-12, 0, 12].flatMap(x => [-12, 0, 12].map(y => <circle key={x + ':' + y} cx={102 + x} cy={132 + y} r="2.8" />))}</g>
      <ellipse cx="92" cy="120" rx="9" ry="5" fill="#fff" opacity=".45" transform="rotate(-30 92 120)" />
      <circle cx="80" cy="168" r="4" fill="#3ddc84" /><circle cx="94" cy="168" r="4" fill="#27302b" />
      <g fill="none" stroke="#ff7a1a" strokeWidth="5" strokeLinecap="round">
        <path d="M160 64a30 30 0 0 1 0 42" opacity=".9" /><path d="M172 52a48 48 0 0 1 0 66" opacity=".5" />
        <path d="M44 64a30 30 0 0 0 0 42" opacity=".9" /><path d="M32 52a48 48 0 0 0 0 66" opacity=".5" />
      </g>
    </svg>
  );
}

export function MapArt({ size = 170 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 200 200">
      <defs><linearGradient id="ma" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#1f2d26" /><stop offset="1" stopColor="#121915" /></linearGradient></defs>
      <ellipse cx="100" cy="186" rx="64" ry="7" fill="#000" opacity=".3" />
      <path d="M24 46l50-18 52 18 50-18v128l-50 18-52-18-50 18z" fill="url(#ma)" stroke="#0b0f0d" strokeWidth="4" strokeLinejoin="round" />
      <path d="M74 28v128M126 46v128" stroke="#2f3d35" strokeWidth="3" />
      <path d="M36 120c30-10 40 20 70 6s40-30 60-20" stroke="#35d0ff" strokeWidth="5" fill="none" strokeLinecap="round" opacity=".7" strokeDasharray="2 10" />
      {[[60, 92, '#3ddc84', 'A'], [140, 78, '#b678ff', 'R'], [104, 130, '#ff7a1a', 'D']].map(([x, y, c, t]) => (
        <g key={t}>
          <circle cx={x} cy={y} r="22" fill={c} opacity=".18" />
          <path d={`M${x} ${y + 26}l-9-12h18z`} fill="#fff" />
          <circle cx={x} cy={y} r="15" fill={c} stroke="#fff" strokeWidth="4" />
          <text x={x} y={y + 5.5} textAnchor="middle" fontFamily="Space Grotesk" fontWeight="700" fontSize="15" fill="#fff">{t}</text>
        </g>
      ))}
    </svg>
  );
}

export function HouseArt({ size = 170 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 200 200">
      <ellipse cx="100" cy="186" rx="68" ry="7" fill="#000" opacity=".3" />
      <rect x="28" y="40" width="144" height="136" rx="10" fill="#151b18" stroke="#0b0f0d" strokeWidth="4" />
      <rect x="36" y="48" width="70" height="60" rx="6" fill="#b678ff" opacity=".28" stroke="#b678ff" strokeWidth="2.5" />
      <rect x="112" y="48" width="52" height="60" rx="6" fill="#4da3ff" opacity=".28" stroke="#4da3ff" strokeWidth="2.5" />
      <rect x="36" y="114" width="56" height="54" rx="6" fill="#ff7a1a" opacity=".28" stroke="#ff7a1a" strokeWidth="2.5" />
      <rect x="98" y="114" width="66" height="54" rx="6" fill="#35d0ff" opacity=".28" stroke="#35d0ff" strokeWidth="2.5" />
      <g fill="none" stroke="#3ddc84" strokeWidth="4" strokeLinecap="round"><path d="M58 70a16 16 0 0 1 24 0" /><path d="M50 62a28 28 0 0 1 40 0" opacity=".5" /></g>
      <circle cx="70" cy="80" r="4.5" fill="#3ddc84" />
      <circle cx="131" cy="141" r="14" fill="#ff4d8d" stroke="#fff" strokeWidth="4" />
      <text x="131" y="146" textAnchor="middle" fontFamily="Space Grotesk" fontWeight="700" fontSize="13" fill="#fff">S</text>
      <text x="70" y="102" textAnchor="middle" fontFamily="Inter" fontWeight="700" fontSize="10" fill="#d7c2ff">KAMAR</text>
      <text x="64" y="160" textAnchor="middle" fontFamily="Inter" fontWeight="700" fontSize="10" fill="#ffc69a">DAPUR</text>
    </svg>
  );
}

export function ContactsArt({ size = 160 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 200 200">
      <ellipse cx="100" cy="186" rx="56" ry="7" fill="#000" opacity=".3" />
      <rect x="50" y="20" width="100" height="160" rx="20" fill="#151b18" stroke="#0b0f0d" strokeWidth="4" />
      {[[52, '#3ddc84', true], [92, '#35d0ff', true], [132, '#8b9a91', false]].map(([y, c, on], i) => (
        <g key={i}>
          <circle cx="78" cy={y} r="13" fill={c} />
          <rect x="98" y={y - 9} width="40" height="7" rx="3.5" fill="#3a4640" />
          <rect x="98" y={y + 3} width="26" height="6" rx="3" fill="#27302b" />
          {on && <circle cx="88" cy={y + 9} r="5" fill="#3ddc84" stroke="#151b18" strokeWidth="2.5" />}
        </g>
      ))}
      <circle cx="148" cy="150" r="22" fill="#ff7a1a" stroke="#0b0f0d" strokeWidth="4" />
      <path d="M140 150l6 6 11-12" stroke="#1a0d02" strokeWidth="5" fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function ConnBanner() {
  const conn = useStore(s => s.conn);
  const [show, setShow] = React.useState(false);
  useEffect(() => {
    if (conn === 'online') { setShow(false); return; }
    const t = setTimeout(() => setShow(true), 4000);
    return () => clearTimeout(t);
  }, [conn]);
  if (!show) return null;
  return (
    <motion.div initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} className="card" style={{ margin: '0 16px 8px', padding: '10px 12px', display: 'flex', gap: 10, alignItems: 'center', fontSize: 13, borderColor: 'color-mix(in srgb, var(--yellow) 50%, transparent)' }}>
      <span className={`conn ${conn}`}><i /></span>
      <span style={{ flex: 1 }}>Belum nyambung ke server radio. Cek internet ya.</span>
      <button className="btn secondary sm" onClick={() => { tapFx(); import('../service.js').then(m => m.reconnect()); }}>Coba lagi</button>
    </motion.div>
  );
}
