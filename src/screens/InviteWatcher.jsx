import { useEffect, useRef } from 'react';
import { useStore, toast } from '../store.js';

// Tell the user when an invite arrives while they're on another tab.
export default function InviteWatcher() {
  const n = useStore(s => s.invites.length);
  const prev = useRef(n);
  useEffect(() => {
    if (n > prev.current) toast('Ada undangan grup baru! Cek tab Kanal', 'info', 3500);
    prev.current = n;
  }, [n]);
  return null;
}
