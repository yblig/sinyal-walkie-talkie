import React from 'react';
import { useStore, EMPTY } from '../store.js';
import { Avatar } from '../components/ui.jsx';

// Points from finished location games, kept on this phone (survives app restarts).
export function Leaderboard() {
  const board = useStore(s => s.board) || EMPTY;
  const rows = Object.values(board).sort((a, b) => b.pts - a.pts).slice(0, 15);
  if (!rows.length) return <div className="card" style={{ padding: 14 }}><p className="muted" style={{ fontSize: 13.5 }}>Belum ada poin. Main game lokasi bareng tim buat ngisi papan peringkat!</p></div>;
  return (
    <div className="list">
      {rows.map((r, i) => (
        <div className="row" key={r.uid}>
          <b className="mono" style={{ width: 24, textAlign: 'center' }}>{['🥇', '🥈', '🥉'][i] || i + 1}</b>
          <Avatar name={r.name} color={r.color} size={36} />
          <div className="grow"><div className="t1">{r.name}</div><div className="t2">{r.games} game · {r.wins} menang</div></div>
          <b style={{ fontFamily: 'var(--display)', fontSize: 18 }}>{r.pts}</b>
        </div>
      ))}
    </div>
  );
}
