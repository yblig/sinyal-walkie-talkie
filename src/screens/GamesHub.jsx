import React from 'react';
import { Radio, ChevronRight, Trophy } from 'lucide-react';
import { useStore, useShallow2 } from '../store.js';
import { Press, Logo } from '../components/ui.jsx';
import { OfflineList } from '../offline/OfflineGames.jsx';
import { LcdBadge } from '../components/sheets.jsx';
import { nav } from '../nav.js';
import { GAMES } from '../game/catalog.js';
import { Leaderboard } from '../game/Leaderboard.jsx';

export default function GamesHub() {
  const groups = useShallow2(s => Object.values(s.groups));
  return (
    <>
      <div className="header"><div className="title"><h1>Game</h1><div className="sub">Main bareng tim, ada yang nggak butuh internet</div></div></div>
      <div className="scroll tab-pad">
        <div className="pad">
          <div className="section-title">📴 Tanpa internet</div>
          <OfflineList />
          <div className="section-title">📍 Pakai lokasi (butuh internet)</div>
          <div className="card" style={{ padding: 14, display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 10 }}>
            {Object.values(GAMES).map(g => <span key={g.name} className="chip" style={{ height: 32 }}>{g.emoji} {g.name}</span>)}
            <p className="muted" style={{ fontSize: 13, width: '100%' }}>Buka grup → tab 🎮 Main. Semua pemain harus satu grup.</p>
          </div>
          {groups.length > 0 && <div className="list">
            {groups.map(g => (
              <Press key={g.gid} className="row" onClick={() => nav.push('channel', { gid: g.gid, tab: 'main' })}>
                <LcdBadge gid={g.gid} color={g.color} size={40} />
                <div className="grow"><div className="t1">{g.name}</div><div className="t2">Main game lokasi di grup ini</div></div>
                <ChevronRight size={18} className="muted" />
              </Press>
            ))}
          </div>}
          <div className="section-title"><Trophy size={14} /> Papan peringkat</div>
          <Leaderboard />
        </div>
      </div>
    </>
  );
}
void Radio; void Logo;
