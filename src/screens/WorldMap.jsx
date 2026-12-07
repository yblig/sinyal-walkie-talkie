import React, { useMemo, useState } from 'react';
import { useStore, S, isOnline } from '../store.js';
import MapView from '../components/MapView.jsx';
import { Conn, Empty, MapArt, Press, Avatar, openSheet } from '../components/ui.jsx';
import { MemberSheet, CreateGroupSheet } from '../components/sheets.jsx';
import { tapFx } from '../lib/sfx.js';
import { distM, fmtDist } from '../lib/location.js';
import { Plus } from 'lucide-react';

export default function WorldMap() {
  const groups = useStore(s => s.groups);
  const members = useStore(s => s.members);
  const myLoc = useStore(s => s.myLoc);
  useStore(s => s.pres);
  const [filter, setFilter] = useState('all');
  const meUid = S().profile.uid;
  const people = useMemo(() => {
    const out = new Map();
    for (const [gid, ms] of Object.entries(members)) {
      if (!groups[gid] || (filter !== 'all' && filter !== gid)) continue;
      for (const card of Object.values(ms)) {
        if (card.uid === meUid) continue;
        const prev = out.get(card.uid);
        if (!prev || card.ts > prev.card.ts) out.set(card.uid, { key: card.uid, uid: card.uid, gid, card });
      }
    }
    return [...out.values()];
  }, [members, groups, filter]);
  const gl = Object.values(groups);

  return (
    <>
      <div className="header glass" style={{ position: 'absolute', left: 0, right: 0, top: 0 }}>
        <div className="title"><h1>Peta</h1><div className="sub"><Conn /> · {people.filter(p => p.card.loc).length} orang kelihatan</div></div>
      </div>
      {gl.length ? (
        <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', paddingTop: 'calc(var(--top) + 70px)' }}>
          <div className="plan-toolbar" style={{ paddingTop: 0 }}>
            <Press className={`chip ${filter === 'all' ? 'on' : ''}`} onClick={() => setFilter('all')}>Semua grup</Press>
            {gl.map(g => <Press key={g.gid} className={`chip ${filter === g.gid ? 'on' : ''}`} onClick={() => setFilter(g.gid)}><span style={{ width: 9, height: 9, borderRadius: 5, background: g.color }} />{g.name}</Press>)}
          </div>
          <div style={{ flex: 1, position: 'relative', display: 'flex', marginBottom: 'calc(var(--tabbar) + var(--bottom) + 20px)', borderRadius: 22, overflow: 'hidden', marginLeft: 12, marginRight: 12, border: '1px solid var(--line)' }}>
            <MapView people={people} onSelect={p => openSheet(MemberSheet, { gid: p.gid, uid: p.uid })} fitKey={filter} />
            <div className="map-panel" style={{ display: 'flex', gap: 8, overflowX: 'auto' }}>
              {people.filter(p => p.card.loc).map(p => (
                <Press key={p.key} className="card" style={{ padding: '7px 11px 7px 7px', display: 'flex', gap: 8, alignItems: 'center', flexShrink: 0, boxShadow: 'var(--shadow-sm)' }} onClick={() => openSheet(MemberSheet, { gid: p.gid, uid: p.uid })}>
                  <Avatar name={p.card.name} color={p.card.color} size={30} online={isOnline(p.uid, p.card)} />
                  <div style={{ textAlign: 'left' }}><div style={{ fontWeight: 650, fontSize: 13 }}>{p.card.name}</div>
                    <div className="muted" style={{ fontSize: 11 }}>{groups[p.gid]?.name}{myLoc ? ` · ${fmtDist(distM(myLoc, p.card.loc))}` : ''}</div></div>
                </Press>
              ))}
            </div>
          </div>
        </div>
      ) : (
        <div className="scroll tab-pad" style={{ paddingTop: 'calc(var(--top) + 80px)' }}>
          <Empty art={<MapArt size={170} />} title="Peta masih kosong" text="Lokasi teman cuma muncul kalau kalian satu grup. Bikin grup dulu, terus undang mereka."
            action={<button className="btn primary" onClick={() => { tapFx(); openSheet(CreateGroupSheet); }}><Plus size={18} /> Bikin grup</button>} />
        </div>
      )}
    </>
  );
}
