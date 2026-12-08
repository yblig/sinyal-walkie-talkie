import React, { useEffect } from 'react';
import { useNav, nav } from './nav.js';
import { motion, AnimatePresence } from 'framer-motion';
import { Radio, Map as MapIcon, Users, UserRound, Gamepad2 } from 'lucide-react';
import { Capacitor } from '@capacitor/core';
import { StatusBar, Style } from '@capacitor/status-bar';
import { useStore, S } from './store.js';
import { native } from './lib/native.js';
import { Layers, Toasts, closeTop, openSheet } from './components/ui.jsx';
import { JoinGroupSheet } from './components/sheets.jsx';
import { takePendingJoin } from './lib/device.js';
import { onOpenUrl } from './lib/push.js';
import { Capacitor as Cap } from '@capacitor/core';
import { tapFx } from './lib/sfx.js';
import { startServices, publishMember, reconnect, net, pushAllRoster, pullCloud } from './service.js';
import { syncKeepAlive } from './lib/keepalive.js';
import { useStore as useStoreRaw } from './store.js';
import { startLocation, initBattery } from './lib/location.js';
import { startRoomLoop } from './lib/rooms.js';
import Onboarding from './screens/Onboarding.jsx';
import Channels from './screens/Channels.jsx';
import Channel from './screens/Channel.jsx';
import WorldMap from './screens/WorldMap.jsx';
import ContactsScreen from './screens/Contacts.jsx';
import Profile from './screens/Profile.jsx';
import PlanEditor from './screens/PlanEditor.jsx';
import RoomWizard from './screens/RoomWizard.jsx';
import OfflineGame from './offline/OfflineGames.jsx';
import GamesHub from './screens/GamesHub.jsx';
import InviteWatcher from './screens/InviteWatcher.jsx';
import { SosOverlay, AlertOverlay, RollcallBanner, SafeTimerBanner } from './components/Safety.jsx';
import { initShake } from './lib/shake.js';
import './game/engine.js';


const SCREENS = { channel: Channel, plan: PlanEditor, wizard: RoomWizard, offline: OfflineGame };
const TABS = [
  { id: 'kanal', label: 'Kanal', Icon: Radio },
  { id: 'peta', label: 'Peta', Icon: MapIcon },
  { id: 'game', label: 'Game', Icon: Gamepad2 },
  { id: 'kontak', label: 'Kontak', Icon: Users },
  { id: 'profil', label: 'Profil', Icon: UserRound }
];

function useTheme() {
  const theme = useStore(s => s.settings.theme);
  const textSize = useStore(s => s.settings.textSize || 1);
  const simple = useStore(s => s.settings.simple);
  const accent = useStore(s => s.settings.accent);
  const nightRed = useStore(s => s.settings.nightRed);
  useEffect(() => { document.documentElement.dataset.accent = accent || 'orange'; document.documentElement.classList.toggle('night-red', !!nightRed); }, [accent, nightRed]);
  useEffect(() => {
    document.documentElement.style.setProperty('--zoom', String(textSize));
    document.documentElement.classList.toggle('simple', !!simple);
  }, [textSize, simple]);
  useEffect(() => {
    const apply = () => {
      const dark = theme === 'dark' || (theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
      document.documentElement.dataset.theme = dark ? 'dark' : 'light';
      document.querySelector('meta[name=theme-color]')?.setAttribute('content', dark ? '#0c100e' : '#eef1ee');
      if (Capacitor.isNativePlatform()) {
        StatusBar.setStyle({ style: dark ? Style.Dark : Style.Light }).catch(() => {});
      }
    };
    apply();
    const mq = matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener?.('change', apply);
    return () => mq.removeEventListener?.('change', apply);
  }, [theme]);
}

function TabBar() {
  const tab = useNav(s => s.tab);
  const unread = useStore(s => Object.values(s.groups).reduce((n, g) => n + (g.unread || 0), 0) + s.invites.length);
  return (
    <nav className="tabbar">
      {TABS.map(({ id, label, Icon }) => (
        <button key={id} className={tab === id ? 'on' : ''} onClick={() => { if (tab !== id) { tapFx(); nav.tab(id); } }}>
          {tab === id && <motion.span layoutId="tabpill" className="pill" transition={{ type: 'spring', damping: 28, stiffness: 380 }} />}
          <Icon size={22} strokeWidth={tab === id ? 2.4 : 2} />
          {label}
          {id === 'kanal' && unread > 0 && <span className="badge">{unread > 99 ? '99+' : unread}</span>}
        </button>
      ))}
    </nav>
  );
}

function Main() {
  const { tab, stack } = useNav();
  useEffect(() => {
    startServices();
    startLocation();
    startRoomLoop();
    initBattery();
    initShake();
    // open a channel from a notification tap (?open=<gid>)
    const openGid = url => { try { const g = new URL(url, location.href).searchParams.get('open'); if (g && S().groups[g]) { nav.tab('kanal'); setTimeout(() => nav.push('channel', { gid: g }), 50); } } catch { /* ignore */ } };
    openGid(location.href);
    if (new URLSearchParams(location.search).get('open')) history.replaceState(null, '', location.pathname + location.search.replace(/[?&]open=[^&]*/, '').replace(/^&/, '?'));
    const offOpen = onOpenUrl(openGid);
    const code = takePendingJoin();
    if (code) setTimeout(() => openSheet(JoinGroupSheet, { initial: code, auto: true }), 600);
    const offBack = native.onBack(() => {
      if (closeTop()) return true;
      const st = useNav.getState();
      if (st.stack.length) { nav.pop(); return true; }
      if (st.tab !== 'kanal') { nav.tab('kanal'); return true; }
      return false;
    });
    native.onResume(() => {
      if (net.status !== 'online') reconnect();
      for (const gid of Object.keys(S().groups)) { publishMember(gid); pullCloud(gid); }
    });
    // leave a durable "last seen here" for the group before the OS may suspend us
    native.onPause(() => pushAllRoster());
    syncKeepAlive();
    import('./lib/keepalive.js').then(m => m.syncVolumePtt());
    window.__keepAudio = Cap.isNativePlatform() && S().settings.background;
    // one-time nudge (Android): allow running with the screen off
    setTimeout(async () => {
      const { keepAliveSupported, batteryExempt, requestBatteryExemption } = await import('./lib/keepalive.js');
      const { storage } = await import('./lib/storage.js');
      const { confirmDialog } = await import('./components/ui.jsx');
      if (!keepAliveSupported || storage.get('askedBattery', false) || !Object.keys(S().groups).length || await batteryExempt()) return;
      storage.set('askedBattery', true);
      if (await confirmDialog({ title: 'Biar radio tetap nyala', text: 'Izinin Sinyal jalan tanpa penghemat baterai, biar pesan dan lokasi tetap nyampe pas layar mati.', ok: 'Izinkan', cancel: 'Nanti' })) requestBatteryExemption();
    }, 2500);
    const unsub = useStoreRaw.subscribe((st, pv) => { if (st.settings.volPtt !== pv.settings.volPtt) import('./lib/keepalive.js').then(m => m.syncVolumePtt()); if (st.settings.background !== pv.settings.background || Object.keys(st.groups).length !== Object.keys(pv.groups).length) syncKeepAlive(); });
    return () => { offBack(); unsub(); offOpen(); };
  }, []);
  const TabScreen = { kanal: Channels, peta: WorldMap, game: GamesHub, kontak: ContactsScreen, profil: Profile }[tab];
  return (
    <div className="shell">
      <AnimatePresence initial={false} mode="popLayout">
        <motion.div key={tab} className="screen tabscreen" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: .18 }}>
          <TabScreen />
        </motion.div>
      </AnimatePresence>
      <TabBar />
      <AnimatePresence>
        {stack.map(entry => {
          const Comp = SCREENS[entry.screen];
          return (
            <motion.div key={entry.key} className="screen" style={{ zIndex: 30, boxShadow: '-10px 0 30px rgba(0,0,0,.35)' }}
              initial={{ x: '100%' }} animate={{ x: 0 }} exit={{ x: '100%' }} transition={{ type: 'spring', damping: 32, stiffness: 330 }}>
              <Comp {...entry.props} />
            </motion.div>
          );
        })}
      </AnimatePresence>
      <InviteWatcher />
      <RollcallBanner />
      <SafeTimerBanner />
      <SosOverlay />
      <AlertOverlay />
    </div>
  );
}

export default function App() {
  useTheme();
  const onboarded = useStore(s => s.onboarded && !!s.profile);
  return (
    <>
      {onboarded ? <Main /> : <Onboarding />}
      <Layers />
      <Toasts />
    </>
  );
}
